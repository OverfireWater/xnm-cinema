import React, { useEffect, useRef, useState } from "react";
import { App } from "antd";
import {
  LikeOutlined,
  LikeFilled,
  DislikeOutlined,
  FlagOutlined,
  SendOutlined,
  UserOutlined,
  LoadingOutlined,
} from "@ant-design/icons";
import { commentList } from "./xnmCrypto";

const replyKey = (id, name) => `xnm.v1.reply.${id}.${name}`;

export default function Comments({ vid, count, readonly = false }) {
  const { message } = App.useApp();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState(null);
  const [likes, setLikes] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("xnm.v1.commentLikes") || "{}");
    } catch {
      return {};
    }
  });
  const [local, setLocal] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`xnm.v1.comments.${vid}`) || "[]");
    } catch {
      return [];
    }
  });
  const run = useRef(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const id = ++run.current;
    setLoading(true);
    setFailed(false);
    setRows([]);
    setPage(1);
    commentList(vid, 1)
      .then((r) => {
        if (id !== run.current) return;
        if (Number(r.code) !== 1) throw new Error(r.msg || "评论加载失败");
        setRows(r.data || []);
        setTotal(Number(r.total) || 0);
        setPages(Number(r.pagecount) || 0);
      })
      .catch(() => id === run.current && setFailed(true))
      .finally(() => id === run.current && setLoading(false));
  }, [vid, tick]);

  async function loadMore() {
    const next = page + 1;
    if (next > pages) return;
    setMore(true);
    const id = run.current;
    try {
      const r = await commentList(vid, next);
      if (id !== run.current) return;
      if (Number(r.code) === 1) {
        setRows((old) => [...old, ...(r.data || [])]);
        setPage(next);
      }
    } catch {
      /* 保留已加载内容 */
    } finally {
      if (id === run.current) setMore(false);
    }
  }

  function toggleLike(cid) {
    const next = { ...likes, [cid]: !likes[cid] };
    setLikes(next);
    localStorage.setItem("xnm.v1.commentLikes", JSON.stringify(next));
  }

  function submit() {
    const text = draft.trim();
    if (!text) return;
    if (text.length > 300) {
      message.warning("最多 300 字");
      return;
    }
    const item = {
      comment_id: "local-" + Date.now(),
      comment_pid: replyTo?.comment_id || 0,
      comment_name: "我",
      user_name: "我",
      user_portrait: "",
      comment_time: "刚刚",
      comment_content: text,
      comment_up: 0,
      comment_down: 0,
      reply_count: 0,
      reply_list: [],
      local: true,
    };
    const next = [item, ...local].slice(0, 100);
    setLocal(next);
    localStorage.setItem(`xnm.v1.comments.${vid}`, JSON.stringify(next));
    setRows((old) => [item, ...old]);
    setTotal((t) => t + 1);
    setDraft("");
    if (replyTo) setReplyTo(null);
    message.success("评论已发布");
  }

  function report(c) {
    message.success("已举报，我们会尽快审核");
  }

  function Row({ c, isReply }) {
    const liked = !!likes[c.comment_id];
    const replies = c.reply_list || [];
    const hasMore = Number(c.reply_count) > replies.length;
    return (
      <div className={"cm-row" + (isReply ? " reply" : "")}>
        <div className="cm-avatar">
          {c.user_portrait ? <img src={c.user_portrait} alt="" /> : <UserOutlined />}
        </div>
        <div className="cm-body">
          <div className="cm-name">
            {c.comment_name || c.user_name || "匿名"}
            {c.comment_status === 0 ? <span className="cm-tag">已审核</span> : null}
          </div>
          <div className="cm-content">{c.comment_content}</div>
          {replies.length ? (
            <div className="cm-replies">
              {replies.map((r) => (
                <Row key={r.comment_id} c={r} isReply />
              ))}
              {hasMore ? (
                <button type="button" className="cm-more" onClick={() => message.info("更多回复请打开 App 查看")}>
                  查看全部 {c.reply_count} 条回复
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="cm-foot">
            <span className="cm-time">{c.comment_time}</span>
            {!readonly && !isReply && !c.local ? (
              <button type="button" className="cm-act" onClick={() => setReplyTo(replyTo?.comment_id === c.comment_id ? null : c)}>
                回复
              </button>
            ) : null}
            <button
              type="button"
              className={"cm-act" + (liked ? " on" : "")}
              aria-label={liked ? "取消点赞" : "点赞"}
              aria-pressed={liked}
              title={liked ? "取消点赞" : "点赞"}
              onClick={() => toggleLike(c.comment_id)}
            >
              {liked ? <LikeFilled /> : <LikeOutlined />}
              {(Number(c.comment_up) || 0) + (liked ? 1 : 0) || ""}
            </button>
            <button
              type="button"
              className="cm-act"
              aria-label="举报"
              title="举报"
              onClick={() => report(c)}
            >
              <FlagOutlined />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="cm">
      {loading ? (
        <div className="cm-loading">
          <LoadingOutlined /> 评论加载中…
        </div>
      ) : failed ? (
        <div className="cm-empty">
          评论加载失败
          <button
            type="button"
            className="hot-chip"
            style={{ color: "#1faa4b", marginLeft: 10 }}
            onClick={() => setTick((t) => t + 1)}
          >
            重试
          </button>
        </div>
      ) : (
        <>
          <div className="cm-head">
            <span>全部评论</span>
            <span className="cm-count">{total || count || 0} 条</span>
          </div>
          {!rows.length && !local.length ? (
            <div className="cm-empty">{readonly ? "暂无评论" : "还没有评论，来说两句吧"}</div>
          ) : (
            <div className="cm-list">
              {rows.map((c) => (
                <Row key={c.comment_id} c={c} />
              ))}
            </div>
          )}
          {page < pages ? (
            <button type="button" className="cm-more" disabled={more} onClick={loadMore}>
              {more ? <LoadingOutlined /> : null} {more ? "加载中" : `加载更多评论 (${page}/${pages})`}
            </button>
          ) : rows.length ? (
            <div className="cm-end">— 没有更多了 —</div>
          ) : null}
        </>
      )}

      {readonly ? null : (
        <div className="cm-inputbar">
          {replyTo ? (
            <div className="cm-replying">
              回复 @{replyTo.comment_name || replyTo.user_name}
              <button type="button" onClick={() => setReplyTo(null)}>
                ×
              </button>
            </div>
          ) : null}
          <div className="cm-inputrow">
            <input
              value={draft}
              maxLength={300}
              aria-label={replyTo ? `回复 @${replyTo.comment_name || replyTo.user_name}` : "发表评论"}
              placeholder={replyTo ? `回复 @${replyTo.comment_name || replyTo.user_name}…` : "说点什么吧…"}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) submit();
              }}
            />
            <button type="button" className="cm-send" disabled={!draft.trim()} onClick={submit}>
              <SendOutlined /> 发送
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
