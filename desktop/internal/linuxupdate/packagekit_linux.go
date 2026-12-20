package linuxupdate

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
)

const (
	service                     = "org.freedesktop.PackageKit"
	transactionInterface        = service + ".Transaction"
	allowDowngrade       uint64 = 1 << 6 // PK_TRANSACTION_FLAG_ENUM_ALLOW_DOWNGRADE
)

var (
	errDenied      = errors.New("授权未通过或操作已取消")
	errUnsupported = errors.New("系统包管理器未能安装本地旧版")
)

func install(path string, downgrade bool) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	// Check the private copy again at the point of use. The UI health check
	// and interactive authorization can leave a long gap before a downgrade.
	pkg, err := verified(filepath.Dir(path))
	if err != nil || pkg.path != path {
		return errors.New("安装包复核失败")
	}
	bus, err := dbus.ConnectSystemBus(dbus.WithContext(ctx))
	if err != nil {
		return err
	}
	defer bus.Close()
	var flags uint64
	if downgrade {
		flags = allowDowngrade
		if current, configured, err := installed(); err == nil && !configured && current == pkg.version {
			flags = 1 << 4 // PK_TRANSACTION_FLAG_ENUM_ALLOW_REINSTALL
		}
	}
	return installFiles(ctx, bus, path, flags)
}

// Use a private connection so the transaction remains alive until Finished.
// The local DEB has an independent release signature, not an APT repository
// signature. PackageKit requests the interactive localinstall-untrusted action.
func installFiles(ctx context.Context, bus *dbus.Conn, path string, flags uint64) error {
	manager := bus.Object(service, "/org/freedesktop/PackageKit")
	var id dbus.ObjectPath
	if err := manager.CallWithContext(ctx, service+".CreateTransaction", 0).Store(&id); err != nil {
		return err
	}
	if !id.IsValid() {
		return errors.New("系统返回的安装事务无效")
	}
	events := make(chan *dbus.Signal, 32)
	bus.Signal(events)
	defer bus.RemoveSignal(events)
	if err := bus.AddMatchSignalContext(ctx, dbus.WithMatchSender(service), dbus.WithMatchObjectPath(id), dbus.WithMatchInterface(transactionInterface)); err != nil {
		return err
	}
	tx := bus.Object(service, id)
	if err := tx.CallWithContext(ctx, transactionInterface+".SetHints", 0, []string{"interactive=true"}).Err; err != nil {
		return err
	}
	// godbus v5.2.2 Object.Call filters the interactive authorization bit.
	// Send the wire message directly so it reaches polkit intact.
	msg := &dbus.Message{
		Type: dbus.TypeMethodCall, Flags: dbus.FlagAllowInteractiveAuthorization,
		Headers: map[dbus.HeaderField]dbus.Variant{
			dbus.FieldPath: dbus.MakeVariant(id), dbus.FieldDestination: dbus.MakeVariant(service),
			dbus.FieldInterface: dbus.MakeVariant(transactionInterface), dbus.FieldMember: dbus.MakeVariant("InstallFiles"),
			dbus.FieldSignature: dbus.MakeVariant(dbus.SignatureOf(flags, []string{path})),
		}, Body: []any{flags, []string{path}},
	}
	if err := (<-bus.SendWithContext(ctx, msg, nil).Done).Err; err != nil {
		var e dbus.Error
		if errors.As(err, &e) {
			switch {
			case strings.HasSuffix(e.Name, ".RefusedByPolicy"), strings.HasSuffix(e.Name, ".NotAuthorized"), strings.HasSuffix(e.Name, ".AccessDenied"), strings.HasSuffix(e.Name, ".Cancelled"):
				return errDenied
			case strings.HasSuffix(e.Name, ".NotSupported"):
				return errUnsupported
			}
		}
		return err
	}
	var problem error
	for {
		select {
		case <-ctx.Done():
			tx.Call(transactionInterface+".Cancel", dbus.FlagNoReplyExpected)
			return ctx.Err()
		case ev, ok := <-events:
			if !ok {
				return errors.New("系统包管理器连接已断开")
			}
			if ev.Path != id || len(ev.Body) == 0 {
				continue
			}
			code, ok := ev.Body[0].(uint32)
			if !ok {
				continue
			}
			switch ev.Name {
			case transactionInterface + ".ErrorCode":
				// PkErrorEnum. Never retry a refused or cancelled request via pkexec.
				switch code {
				case 17, 48, 65:
					problem = errDenied
				case 3, 9, 27, 29, 41:
					if problem == nil {
						problem = errUnsupported
					}
				default:
					if problem != errDenied {
						problem = fmt.Errorf("系统安装错误 %d", code)
					}
				}
			case transactionInterface + ".Finished":
				if code == 3 || code == 9 {
					return errDenied
				}
				if problem != nil {
					return problem
				}
				if code != 1 {
					return fmt.Errorf("系统安装未完成，退出状态 %d", code)
				}
				return nil
			}
		}
	}
}
