import React from "react";
import {
  App,
  Button,
  Card,
  Flex,
  Progress,
  Typography,
  Popconfirm,
  Empty,
} from "antd";
import {
  useOffline,
  pause,
  saveOffline,
  openOffline,
  removeOffline,
} from "./offline";
export default function Downloads({ play }) {
  const rows = useOffline();
  const { message } = App.useApp();
  return (
    <Flex vertical gap={12}>
      {!rows.length && (
        <Empty description="在点播播放器中选择离线缓存">
          <Button type="primary" onClick={() => window.history.back()}>
            返回上一页
          </Button>
        </Empty>
      )}
      {rows.map((row) => (
        <Card key={row.id} size="small" title={row.title} extra={row.state}>
          <Progress
            percent={row.total ? Math.round((100 * row.bytes) / row.total) : 0}
            status={row.state === "失败" ? "exception" : undefined}
          />
          <Flex align="center" justify="space-between" wrap gap={12}>
            <Typography.Text type="secondary">
              {(row.bytes / 1048576).toFixed(1)} MB {row.problem}
            </Typography.Text>
            <Flex wrap gap={8}>
              {row.state === "运行中" ? (
                <Button onClick={() => pause(row)}>暂停</Button>
              ) : (
                <>
                  {row.state === "已完成" ? (
                    <Button
                      type="primary"
                      onClick={async () => {
                        try {
                          const url = await openOffline(row);
                          play({
                            title: row.title,
                            id: "offline:" + row.id,
                            offline: true,
                            episodes: [{ name: "离线", url }],
                          });
                        } catch (e) {
                          message.error(e.message);
                        }
                      }}
                    >
                      离线播放
                    </Button>
                  ) : (
                    <Button onClick={() => saveOffline(row.url, row.title)}>
                      继续下载
                    </Button>
                  )}
                  <Popconfirm
                    title="删除此缓存？"
                    onConfirm={() => removeOffline(row)}
                  >
                    <Button danger>删除</Button>
                  </Popconfirm>
                </>
              )}
            </Flex>
          </Flex>
        </Card>
      ))}
    </Flex>
  );
}
