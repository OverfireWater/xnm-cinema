import React, { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal, Progress, Switch } from "antd";
import { CloudDownloadOutlined } from "@ant-design/icons";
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

function useUpdate() {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const [notice, setNotice] = useState("");
  const send = useRef(null);

  useEffect(() => {
    // 桥可能晚于 React 挂载。宿主收到 ready 后自行决定是否检查。
    let ready = false;
    let timer;
    let request = 0;
    let pending = false;
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(poll, document.hidden ? 3000 : 500);
    }
    function poll() {
      if (pending) return;
      if (typeof window.qingjuUpdate !== "function") {
        schedule();
        return;
      }
      run(ready ? "status" : "ready");
    }
    async function run(action) {
      // 用户操作优先于在途轮询，丢弃操作前的旧快照。
      const id = ++request;
      clearTimeout(timer);
      pending = true;
      if (action !== "status") setBusy(true);
      try {
        const next = await window.qingjuUpdate(action);
        if (id !== request) return;
        ready = true;
        if (action === "ready") window.dispatchEvent(new Event("qingju-update-ready"));
        setStatus(next);
        if (next.message && !["downloading", "verifying", "installing"].includes(next.state)) {
          setNotice(next.message);
        }
        // 常规轮询成功不应立即抹去按钮操作失败的原因。
        setFailure((previous) => (action !== "status" || previous?.poll ? null : previous));
      } catch (error) {
        if (id !== request) return;
        setFailure({
          poll: action === "status",
          text: error?.message || "更新服务暂时不可用，请重试。",
        });
      } finally {
        if (id === request) {
          pending = false;
          setBusy(false);
          schedule();
        }
      }
    }
    send.current = run;
    document.addEventListener("visibilitychange", poll);
    poll();
    return () => {
      request++;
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
  const message = status?.message || (notice !== seenNotice && state === "idle" ? notice : "");
  const available = state === "available";
  const downloading = state === "downloading";
  const installing = state === "installing";
  const retry = state === "error" || state === "cancelled";
  const percent = size > 0 ? Math.min(100, Math.floor((received * 100) / size)) : 0;

  useEffect(() => {
    if (playing) return;
    if ((available && latest !== seenVersion) || notice !== seenNotice) setOpen(true);
  }, [playing, available, latest, seenVersion, notice, seenNotice]);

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
                <span>安装包大小</span>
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
              disabled={!status || busy || installing}
              onChange={(value) => send.current(value ? "auto-on" : "auto-off")}
            />
          </label>
          {!installing && (
            <div className="update-actions">
              {downloading || state === "verifying" ? (
                <>
                  <Button danger disabled={busy} onClick={() => send.current("cancel")}>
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
                    loading={state === "checking"}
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
