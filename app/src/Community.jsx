import React, { useState, useEffect } from "react";
import {
  Button,
  Flex,
  App,
  Modal,
  Tabs,
  Form,
  Input,
  Typography,
  Empty,
  Popconfirm,
  Alert,
  Switch,
} from "antd";
import { account, request } from "./sync";
import { parseList, persistent } from "./library";
export function Board({ room }) {
  const { message } = App.useApp();
  const [rows, set] = useState([]),
    [text, edit] = useState("");
  async function send(op = "read", id) {
    try {
      const data = await request({ op, room, id, text });
      set(data.rows);
      if (op === "post") edit("");
    } catch (e) {
      message.error(e.message);
    }
  }
  useEffect(() => {
    send();
  }, [room]);
  return (
    <Flex vertical gap={10}>
      <Flex gap={8}>
        {room !== "announcements" && (
          <Input.Search
            placeholder={
              room === "requests" ? "片名、年份和需求" : "发布到共享讨论区"
            }
            maxLength={500}
            value={text}
            onChange={(e) => edit(e.target.value)}
            enterButton="发布"
            onSearch={() => text.trim() && send("post")}
          />
        )}
        <Button onClick={() => send()}>刷新</Button>
      </Flex>
      {!rows.length && (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无消息" />
      )}
      {rows.map((x) => (
        <Flex key={x.id} vertical>
          <Typography.Text type="secondary">
            {x.author} · {new Date(x.created).toLocaleString()}{" "}
            {x.author === account()?.name && (
              <Button
                type="link"
                size="small"
                onClick={() => send("delete", x.id)}
              >
                删除
              </Button>
            )}
          </Typography.Text>
          <Typography.Text style={{ overflowWrap: "anywhere" }}>
            {x.body}
          </Typography.Text>
        </Flex>
      ))}
    </Flex>
  );
}
const keys = ["stars", "history", "views"];
export default function Community({ insert }) {
  const { message } = App.useApp(),
    [open, toggle] = useState(false),
    [user, set] = useState(account),
    [auto, autoSet] = persistent("autonext", true),
    [resume, resumeSet] = persistent("resume", true);
  async function action(op, identity = user) {
    try {
      const data =
        op === "upload"
          ? Object.fromEntries(
              keys.map((k) => [
                k,
                JSON.parse(localStorage.getItem("xnm.v1." + k) || "null"),
              ]),
            )
          : undefined;
      const res = await request({ op, data }, identity);
      if (op === "me") {
        const who = { ...identity, name: res.name };
        localStorage.setItem("xnm.account", JSON.stringify(who));
        set(who);
        message.success("连接成功");
      }
      if (op === "upload") message.success("已保存到同步服务");
      if (op === "restore") {
        if (!res.data) throw Error("还没有备份");
        for (const k of keys) {
          const value = res.data[k];
          if (value == null) localStorage.removeItem("xnm.v1." + k);
          else localStorage.setItem("xnm.v1." + k, JSON.stringify(value));
        }
        location.reload();
      }
      if (op === "feed") {
        if (!res.list?.length) throw Error("服务器未发布片单");
        insert(parseList(JSON.stringify(res.list)));
        toggle(false);
      }
    } catch (e) {
      message.error(e.message);
    }
  }
  const settings = (
    <Flex vertical gap={16}>
      <Flex justify="space-between">
        自动播放下一集
        <Switch checked={auto} onChange={autoSet} />
      </Flex>
      <Flex justify="space-between">
        从上次进度继续
        <Switch checked={resume} onChange={resumeSet} />
      </Flex>
      {user ? (
        <>
          <Typography.Text>
            {user.name} · {user.host}
          </Typography.Text>
          <Alert
            type="info"
            title="备份会同步收藏、观看记录和排行，含自定义节目地址。离线文件不会上传。"
          />
          <Flex wrap gap={8}>
            <Popconfirm
              title="覆盖远端备份？"
              onConfirm={() => action("upload")}
            >
              <Button>上传备份</Button>
            </Popconfirm>
            <Popconfirm
              title="覆盖当前观看记录、排行和收藏并刷新？"
              onConfirm={() => action("restore")}
            >
              <Button>恢复备份</Button>
            </Popconfirm>
            <Button onClick={() => action("feed")}>同步片单</Button>
            <Button
              onClick={() => {
                localStorage.removeItem("xnm.account");
                set(null);
                toggle(false);
              }}
            >
              断开连接
            </Button>
          </Flex>
        </>
      ) : (
        <Form layout="vertical" onFinish={(v) => action("me", v)}>
          <Typography.Paragraph type="secondary">
            可选的独立同步服务。密钥由自建服务器生成，请勿输入小柠檬账号。连接后会提交节目代号用于共享排行。断开后保留本机记录。
          </Typography.Paragraph>
          <Form.Item label="服务地址" name="host" rules={[{ required: true }]}>
            <Input placeholder="https://…" />
          </Form.Item>
          <Form.Item
            label="设备密钥"
            name="code"
            rules={[
              {
                pattern: /^[a-f0-9]{64}$/,
                required: true,
                message: "请输入 64 位设备密钥",
              },
            ]}
          >
            <Input.Password autoComplete="off" />
          </Form.Item>
          <Button htmlType="submit" type="primary">
            连接同步服务
          </Button>
        </Form>
      )}
    </Flex>
  );
  return (
    <>
      <Button onClick={() => toggle(true)}>
        {user ? user.name + " · 设置" : "设置与同步"}
      </Button>
      <Modal
        title="个人中心"
        open={open}
        destroyOnHidden
        onCancel={() => toggle(false)}
        footer={null}
      >
        <Tabs
          items={[
            { key: "settings", label: "播放与同步", children: settings },
            ...(user
              ? [
                  {
                    key: "news",
                    label: "系统消息",
                    children: <Board room="announcements" />,
                  },
                  {
                    key: "requests",
                    label: "留言求片",
                    children: <Board room="requests" />,
                  },
                ]
              : []),
          ]}
        />
      </Modal>
    </>
  );
}
