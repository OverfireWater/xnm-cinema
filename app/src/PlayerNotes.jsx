import React, { useEffect, useState } from "react";
import {
  Button,
  Flex,
  Input,
  Space,
  Switch,
  Tabs,
  Typography,
  Descriptions,
  Alert,
} from "antd";
import { Board } from "./Community";
import { account, mediaKey } from "./sync";
import { clock, persistent } from "./library";

function useCues(video, notes, visible, live) {
  useEffect(() => {
    if (!video || !window.VTTCue || !visible) return;
    const label = "本机弹幕";
    const track =
      Array.from(video.textTracks).find((t) => t.label === label) ||
      video.addTextTrack("captions", label, "zh");
    track.mode = "showing";
    const cues = [];
    for (const note of notes) {
      if (note.type !== "danmu" || (live && Date.now() - note.created > 5000))
        continue;
      const text = note.text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const cue = new VTTCue(note.time, note.time + 5, text);
      cue.line = 1 + (cues.length % 4);
      track.addCue(cue);
      cues.push(cue);
    }
    return () => {
      for (const cue of cues) if (cue.track === track) track.removeCue(cue);
      track.mode = "disabled";
    };
  }, [video, notes, visible, live]);
}

export default function PlayerNotes({ item, ep, index, video }) {
  const [notes, store] = persistent(
    "notes." + JSON.stringify([item.id, index]),
    [],
  );
  const [visible, toggle] = useState(true);
  const [draft, setDraft] = useState({ danmu: "", discussion: "" });
  const supported = Boolean(window.VTTCue && video?.addTextTrack);
  useCues(video, notes, visible && supported, item.live);
  function panel(type) {
    const danmu = type === "danmu";
    const entries = notes.filter((n) => n.type === type);
    function send() {
      const text = draft[type].trim();
      if (!text || !video) return;
      store(
        [
          { type, text, time: video.currentTime, created: Date.now() },
          ...notes,
        ].slice(0, 500),
      );
      setDraft({ ...draft, [type]: "" });
      if (danmu) toggle(true);
    }
    return (
      <Flex gap={10} vertical>
        <Flex align="center" gap={12} wrap>
          {danmu && (
            <Space>
              <Switch
                aria-label="显示弹幕"
                checked={visible && supported}
                disabled={!supported}
                onChange={toggle}
              />
              显示弹幕
            </Space>
          )}
          <Typography.Text type="secondary">
            仅保存在本机 · 每集保留最近 500 条
          </Typography.Text>
        </Flex>
        {danmu && !supported && (
          <Alert type="warning" title="当前浏览器不支持定时文本轨道" />
        )}
        <Input.Search
          placeholder={danmu ? "发送弹幕" : "写下讨论"}
          value={draft[type]}
          onChange={(e) => setDraft({ ...draft, [type]: e.target.value })}
          maxLength={danmu ? 60 : 500}
          enterButton={danmu ? "发弹幕" : "发布讨论"}
          onSearch={send}
          disabled={!video || (danmu && !supported)}
        />
        <Flex vertical gap={6} style={{ maxHeight: 180, overflowY: "auto" }}>
          {entries.map((n) => (
            <Flex key={n.created} gap={8} align="center">
              {item.live ? (
                <Typography.Text type="secondary">
                  {new Date(n.created).toLocaleString()}
                </Typography.Text>
              ) : (
                <Button
                  size="small"
                  type="link"
                  onClick={() => {
                    video.currentTime = n.time;
                  }}
                >
                  {clock(n.time)}
                </Button>
              )}
              <Typography.Text style={{ flex: 1, overflowWrap: "anywhere" }}>
                {n.text}
              </Typography.Text>
              <Button
                type="text"
                size="small"
                onClick={() => store(notes.filter((v) => v !== n))}
              >
                删除
              </Button>
            </Flex>
          ))}
        </Flex>
      </Flex>
    );
  }
  return (
    <Tabs
      size="small"
      items={[
        { key: "danmu", label: "弹幕", children: panel("danmu") },
        ...(account() && !item.local && !item.offline
          ? [
              {
                key: "community",
                label: "共享讨论",
                children: (
                  <Board
                    room={"movie:" + mediaKey(JSON.stringify([item.id, index]))}
                  />
                ),
              },
            ]
          : []),
        { key: "discussion", label: "讨论", children: panel("discussion") },
        {
          key: "details",
          label: "详情",
          children: (
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: "title",
                  label: "片名",
                  children: [item.title, item.en].filter(Boolean).join(" · "),
                },
                {
                  key: "episode",
                  label: item.live ? "频道" : "正在播放",
                  children: ep.name,
                },
                {
                  key: "meta",
                  label: "信息",
                  children: [
                    item.year,
                    item.genre,
                    item.live ? "直播" : `共 ${item.episodes.length} 集`,
                  ]
                    .filter(Boolean)
                    .join(" · "),
                },
                {
                  key: "desc",
                  label: "简介",
                  children: item.desc || "暂无简介",
                },
              ]}
            />
          ),
        },
      ]}
    />
  );
}
