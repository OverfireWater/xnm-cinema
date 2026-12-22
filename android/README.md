# Android 原版去广告包

2.4.3 起，Android 发行附件 `qingju_2.4.3_android_adfree.apk` 改为**原版应用的去广告版本**，基于 `samples/original.apk`（`com.jinrisyxj.measure.xnme` 2.2.1，versionCode 121）修改。

## 处理步骤

1. `java -jar tools/apktool-new.jar d samples/original.apk -o tools/modified-apk` 解码。
2. 修改 `lib/arm64-v8a/libapp.so`（Dart AOT）：
   - `0x60ad0c`：`dart:io` 的 `exit` 包装函数首指令改为 `ret`；
   - `0x78ba70 / 0x78ba9c / 0x78bac8 / 0x78baf4`：4 处本地校验的 `b.ne` 改为无条件跳过退出；
   - `0x78bb98`：初始化分支改为无条件跳转（原始 `sub_0x25ba44` 判空失败会走 exit 并跳过初始化）。
3. 替换 Java 侧返回值，使其与官方证书一致：
   - `smali_classes3/h0/b.smali` 的 `b(Context)` 返回官方证书 SHA1 `53ea87c9…`；
   - `smali_classes4/j1/f.smali` 的 `e([B)` 返回官方证书 SHA256 `4F22347E…`；
   - `smali_classes2/g/g.smali` 的 `a(Context,String)` 返回官方证书 MD5 `1dda11e5…`。
4. 禁用广告分发：`smali_classes3/i0/a.smali` 的 `onMethodCall` 改为 `notImplemented`（保留 SDK 类，避免启动崩溃）。
5. 删除 `lib/armeabi-v7a`，只保留 arm64。
6. 放回官方 `META-INF/CERT.RSA`（1272 字节证书 DER，MD5 `1dda11e52ac41872c38e906c12f8d67c`）。应用会读取它计算 `sign`，缺少或被替换都会触发服务端「破解版」拦截。
7. `android/finalize.py`：加 `assets/pad.bin` 与 ZIP 注释，把 APK 体积补到官方 `44,084,746` 字节。
8. `android/v2sign.py`：自行写入 APK Signature Scheme v2 签名块。apksigner 会无条件删除 `META-INF/*.RSA`，因此不能用它签名。

## 重新生成

```bash
python3 android/finalize.py   # 需要 tools/local.key.pem、tools/local.cert.der
java -jar tools/apksigner.jar verify --verbose release/v2.4.3-adfree/qingju_2.4.3_android_adfree.apk
```

产物应满足：`apksigner verify` 通过（v2）、`META-INF/CERT.RSA` 为 1272 字节、APK 大小 `44,084,746`。

## 已知限制

- 使用项目自己的证书（`CN=XNM-Local`）签名，与原版签名不同，需先卸载原版再安装。
- 仅 arm64 设备可用。
- 广告分发入口被禁用后，开屏、插屏与激励广告不再加载；依赖广告回调的功能可能无响应。
