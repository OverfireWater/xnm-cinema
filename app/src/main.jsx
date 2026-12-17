import { StyleProvider } from "@ant-design/cssinjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { ConfigProvider, App as AntApp, theme } from "antd";
import zhCN from "antd/locale/zh_CN";
import "antd/dist/reset.css";
import App from "./App";
const background = "#0c1010";
const design = {
  algorithm: theme.darkAlgorithm,
  token: {
    colorPrimary: "#d9fa68",
    colorLink: "#d9fa68",
    colorBgLayout: background,
    colorBgContainer: "#171f1d",
    borderRadius: 12,
    fontSize: 15,
  },
  components: {
    Button: { primaryColor: "#151914", autoInsertSpace: false },
    Layout: { headerBg: background, footerBg: background },
    Menu: {
      itemBg: background,
      horizontalItemSelectedColor: "#d9fa68",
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
