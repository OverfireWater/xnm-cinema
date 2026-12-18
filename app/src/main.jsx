import { StyleProvider } from "@ant-design/cssinjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { ConfigProvider, App as AntApp, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import "antd/dist/reset.css";
import "./ui.css";
import App from "./App";
const background = "#f8f9f8";
const design = {
  algorithm: theme.defaultAlgorithm,
  token: {
    colorPrimary: "#1faa4b",
    colorLink: "#1faa4b",
    colorBgLayout: background,
    colorBgContainer: "#ffffff",
    borderRadius: 12,
    fontSize: 15,
  },
  components: {
    Button: { primaryColor: "#ffffff", autoInsertSpace: false },
    Layout: { headerBg: background, footerBg: "#fff" },
    Menu: {
      itemBg: "transparent",
      horizontalItemSelectedColor: "#29854a",
      itemPaddingInline: 12,
    },
    Card: { borderRadiusLG: 14 },
  },
};
createRoot(document.getElementById("root")).render(
  <StyleProvider hashPriority="high">
    <ConfigProvider
      locale={zhCN}
      theme={design}
      button={{ autoInsertSpace: false }}
    >
      <AntApp>
        <App />
      </AntApp>
    </ConfigProvider>
  </StyleProvider>,
);
