import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal, Progress, Switch } from "antd";
import { CloudDownloadOutlined, SyncOutlined } from "@ant-design/icons";
import "./DesktopUpdate.css";

const titles = {
  idle: "版本更新",
  checking: "正在检查更新…",
  current: "已是最新版本",
  available: "发现新版本",
  downloading: "正在下载更新",
  verifying: "正在校验安装包…",
  installing: "正在安装更新，请勿退出",
  error: "更新失败",
  cancelled: "更新已取消",
};

// 原生桥必须每次都有上限，否则界面会永久停在「正在检查更新…」。
const BUDGET = { check: 20000, other: 30000 };
const POLL_ACTIVE = 600;
const POLL_HIDDEN = 3000;

function bytes(value) {
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${Number(value.toFixed(1))} ${units[i]}`;
}

function versionLabel(version) {
  return `v${version.replace(/^v/i, "")}`;
}

function budget(action) {
  // 专项测试可注入更短的预算，正式环境没有这个对象。
  const custom = typeof window === "undefined" ? null : window.qingjuUpdateTimeouts;
  const ms = custom ? Number(custom[action]) : NaN;
  if (Number.isFinite(ms) && ms > 0) return ms;
  return action === "check" ? BUDGET.check : BUDGET.other;
}

function request(action) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new Error(
          action === "check"
            ? "检查更新超时，请检查网络后重试"
            : "更新操作超时，请重试",
        ),
      );
    }, budget(action));
    let call;
    try {
      call = window.qingjuUpdate(action);
    } catch (error) {
      settled = true;
      clearTimeout(timer);
      reject(error instanceof Error ? error : new Error(String(error)));
      return;
    }
    Promise.resolve(call).then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function useUpdate() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState("");
  const send = useRef(null);

  useEffect(() => {
    let live = true;
    let ready = false;
    let signaled = false;
    let timer;
    let seq = 0;
    let polling = false;
    function later(ms) {
      clearTimeout(timer);
      timer = setTimeout(poll, ms);
    }
    function apply(next) {
      setStatus(next);
      if (next?.message && !["downloading", "verifying", "installing"].includes(next.state)) {
        setNotice(next.message);
      }
    }
    function poll() {
      if (!live || polling) return;
      if (typeof window.qingjuUpdate !== "function") {
        later(800);
        return;
      }
      polling = true;
      const id = ++seq;
      request(ready ? "status" : "ready")
        .then((next) => {
          if (!live || id !== seq) return;
          ready = true;
          if (!signaled) {
            signaled = true;
            window.dispatchEvent(new Event("qingju-update-ready"));
          }
          apply(next);
          setFailure((previous) => (previous?.poll ? null : previous));
        })
        .catch((error) => {
          if (!live || id !== seq) return;
          const text = error?.message || "更新服务暂时不可用，请重试。";
          setFailure((previous) => (previous && !previous.poll ? previous : { poll: true, text }));
        })
        .finally(() => {
          if (!live) return;
          polling = false;
          later(document.hidden ? POLL_HIDDEN : POLL_ACTIVE);
        });
    }
    // 用户操作立即抢占轮询，且无论成功、失败还是超时都恢复可交互状态。
    async function action(name) {
      if (typeof window.qingjuUpdate !== "function") {
        setFailure({ poll: false, text: "更新服务尚未就绪，请稍后重试。" });
        return;
      }
      const id = ++seq;
      polling = false;
      clearTimeout(timer);
      setBusy(true);
      setFailure(null);
      try {
        const next = await request(name);
        if (!live || id !== seq) return;
        apply(next);
      } catch (error) {
        if (!live || id !== seq) return;
        setFailure({ poll: false, text: error?.message || "更新服务暂时不可用，请重试。" });
      } finally {
        if (!live) return;
        setBusy(false);
        later(document.hidden ? POLL_HIDDEN : POLL_ACTIVE);
      }
    }
    send.current = action;
    document.addEventListener("visibilitychange", poll);
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  return { status, busy, failure: failure?.text, notice, send };
}

export default function DesktopUpdate({ version, playing }) {
  const { status, busy, failure, notice, send } = useUpdate();
  const { state = "idle", current, latest, size, method, notes, received = 0, speed = 0 } = status || {};
  const [open, setOpen] = useState(false);
  const [seenVersion, setSeenVersion] = useState("");
  const [seenNotice, setSeenNotice] = useState("");
  const [waited, setWaited] = useState(0);
  const message = status?.message || (notice !== seenNotice && state === "idle" ? notice : "");
  const checking = state === "checking";
  const available = state === "available";
  const downloading = state === "downloading";
  const installing = state === "installing";
  const retry = state === "error" || state === "cancelled";
  const percent = size > 0 ? Math.min(100, Math.floor((received * 100) / size)) : 0;

  useEffect(() => {
    if (playing) return;
    if ((available && latest !== seenVersion) || notice !== seenNotice) setOpen(true);
  }, [playing, available, latest, seenVersion, notice, seenNotice]);

  // 显示已等待秒数，避免「转圈但没有反馈」被当成卡死。
  useEffect(() => {
    if (!checking) {
      setWaited(0);
      return undefined;
    }
    const started = Date.now() - (status?.elapsed_ms || 0);
    const tick = () => setWaited(Math.max(0, Math.round((Date.now() - started) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [checking, status?.elapsed_ms]);

  function close() {
    if (installing) return;
    if (latest) setSeenVersion(latest);
    setSeenNotice(notice);
    setOpen(false);
  }

  const activity = downloading
    ? `${percent}%`
    : {
        checking: "检查中",
        available: "有新版本",
        verifying: "校验中",
        installing: "安装中",
        error: "更新失败",
      }[state];
  return (
    <>
      <button type="button" className="xnm-side-version" onClick={() => setOpen(true)}>
        <CloudDownloadOutlined />
        <span>版本更新</span>
        <b className={activity ? "update-activity" : ""}>
          {activity || versionLabel(current || version)}
        </b>
      </button>
      <Modal
        title={titles[state]}
        centered
        width={464}
        open={open}
        closable={!installing}
        keyboard={!installing}
        mask={{ closable: !installing }}
        onCancel={close}
        footer={null}
      >
        <div className="xnm-update desktop-update">
          {message && <Alert type="info" showIcon title={message} />}
          <div className="xnm-update-row">
            <span>当前版本</span>
            <b>{versionLabel(current || version)}</b>
          </div>
          {latest && (
            <div className="xnm-update-row">
              <span>最新版本</span>
              <b>{versionLabel(latest)}</b>
            </div>
          )}
          {latest && state !== "current" && (
            <>
              <div className="xnm-update-row">
                <span>{method && method.includes("增量") ? "增量包大小" : "安装包大小"}</span>
                <b>{size > 0 ? bytes(size) : "未知"}</b>
              </div>
              <div className="xnm-update-row">
                <span>更新方式</span>
                <b>{!method || method === "full" || method.includes("完整包") ? "完整包" : method}</b>
              </div>
              <section className="update-notes">
                <strong>更新日志</strong>
                <div>{notes || "暂无更新日志"}</div>
              </section>
            </>
          )}
          {downloading && (
            <section>
              <Progress
                percent={percent}
                status="active"
                strokeColor="var(--xnm-green)"
                aria-label="下载进度"
              />
              <div className="update-transfer">
                <span>已下载 {bytes(received)}</span>
                <span>{bytes(speed)}/s</span>
                <span>剩余 {size > 0 ? bytes(Math.max(0, size - received)) : "未知"}</span>
              </div>
            </section>
          )}
          {checking && (
            <div className="update-checking" role="status">
              <span>正在联网获取发行信息，已等待 {waited} 秒</span>
              {waited >= 8 ? (
                <small>网络较慢，可停止本次检查后重试，也可以直接重新检查。</small>
              ) : null}
            </div>
          )}
          {(!status || failure || status.error) && (
            <Alert
              type={failure || status?.error ? "error" : "info"}
              showIcon
              title={failure || status?.error || "正在连接更新服务…"}
            />
          )}
          <label className="update-auto">
            启动时自动检查更新
            <Switch
              aria-label="启动时自动检查更新"
              checked={!!status?.auto}
              disabled={!status || installing}
              onChange={(value) => send.current(value ? "auto-on" : "auto-off")}
            />
          </label>
          {!installing && (
            <div className="update-actions">
              {checking ? (
                <>
                  <Button onClick={() => send.current("cancel")}>停止检查</Button>
                  <Button type="primary" aria-label="重新检查" onClick={() => send.current("check")}>
                    <SyncOutlined spin={busy} /> 重新检查
                  </Button>
                </>
              ) : downloading || state === "verifying" ? (
                <>
                  <Button danger onClick={() => send.current("cancel")}>
                    取消更新
                  </Button>
                  <Button type="primary" onClick={close}>
                    {downloading ? "后台下载" : "后台校验"}
                  </Button>
                </>
              ) : (
                <>
                  {(available || (retry && latest)) && (
                    <Button
                      type="link"
                      style={{ marginRight: "auto" }}
                      disabled={busy}
                      onClick={() => send.current("check")}
                    >
                      重新检查
                    </Button>
                  )}
                  {available && <Button onClick={close}>暂不更新</Button>}
                  <Button
                    type="primary"
                    disabled={!status || busy}
                    onClick={() => send.current(available || (retry && latest) ? "start" : "check")}
                  >
                    {available ? "下载并安装" : retry ? (latest ? "重试" : "重新检查") : "检查更新"}
                  </Button>
                </>
              )}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
