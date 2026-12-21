Target amd64-unicode
!include "MUI2.nsh"
!include "LogicLib.nsh"
!define APP "青橘放映室"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\QingJu"
!define WVKEY "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
Name "${APP} ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\QingJu"
InstallDirRegKey HKCU "${KEY}" "InstallLocation"
RequestExecutionLevel user
; Independent zlib streams preserve unchanged regions for future binary deltas.
SetCompressor zlib
VIProductVersion "${VERSION}.0"
VIAddVersionKey "CompanyName" "xnm-cinema contributors"
VIAddVersionKey "InternalName" "QingJuSetup"
VIAddVersionKey "OriginalFilename" "qingju_${VERSION}_windows_x64_setup.exe"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "FileDescription" "${APP} x64 安装程序"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "© 2026 xnm-cinema contributors"
!define MUI_ICON "${WORK}/qingju.ico"
!define MUI_UNICON "${WORK}/qingju.ico"
!define MUI_WELCOMEPAGE_TEXT "请先退出正在运行的青橘放映室。下一步可选择安装位置。$\r$\n$\r$\n若系统缺少 WebView2，安装向导将联网安装微软官方运行时。"
!insertmacro MUI_PAGE_WELCOME
!define MUI_DIRECTORYPAGE_TEXT_TOP "请选择当前用户可写的专用文件夹。可以直接修改路径，也可以点击“浏览”选择。"
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CheckDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\QingJu.exe"
!define MUI_FINISHPAGE_RUN_TEXT "启动青橘放映室"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function CheckDirectory
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 == ""
    ; 2.4.1 only stored the quoted uninstall command.
    ReadRegStr $1 HKCU "${KEY}" "UninstallString"
    ${If} $1 == '"$LOCALAPPDATA\Programs\QingJu\Uninstall.exe"'
      StrCpy $0 "$LOCALAPPDATA\Programs\QingJu"
    ${EndIf}
  ${EndIf}
  ${If} ${FileExists} "$0\QingJu.exe"
  ${AndIf} $0 != ""
    ${If} $INSTDIR != $0
      MessageBox MB_ICONEXCLAMATION|MB_OK "已安装在 $0。请先卸载旧版再更换目录，或选择原目录更新。" /SD IDOK
      Abort
    ${EndIf}
  ${ElseIf} ${FileExists} "$INSTDIR\*.*"
    FindFirst $1 $2 "$INSTDIR\*.*"
    ${DoWhile} $2 != ""
      ${If} $2 != "."
      ${AndIf} $2 != ".."
        FindClose $1
        MessageBox MB_ICONEXCLAMATION|MB_OK "请选择一个空文件夹，以免覆盖已有文件。" /SD IDOK
        Abort
      ${EndIf}
      FindNext $1 $2
    ${Loop}
    FindClose $1
  ${EndIf}
  ClearErrors
  CreateDirectory "$INSTDIR"
  GetTempFileName $1 "$INSTDIR"
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION|MB_OK "无法写入所选目录，请选择其他文件夹。" /SD IDOK
    Abort
  ${EndIf}
  Delete "$1"
FunctionEnd

Function EnsureWebView
  StrCpy $2 0
  checkRuntime:
  SetRegView 32
  ReadRegStr $0 HKLM "${WVKEY}" "pv"
  ${If} $0 == ""
  ${OrIf} $0 == "0.0.0.0"
    ReadRegStr $0 HKCU "${WVKEY}" "pv"
  ${EndIf}
  SetRegView 64
  ${If} $0 != ""
  ${AndIf} $0 != "0.0.0.0"
    Return
  ${EndIf}
  ${If} $2 != 0
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "WebView2 安装未完成，请检查网络后重试。" /SD IDCANCEL IDRETRY installRuntime
    Abort
  ${EndIf}
  installRuntime:
  StrCpy $2 1
  InitPluginsDir
  File /oname=$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe "${WORK}/MicrosoftEdgeWebview2Setup.exe"
  DetailPrint "正在安装 Microsoft Edge WebView2…"
  ExecWait '"$PLUGINSDIR\MicrosoftEdgeWebview2Setup.exe" /silent /install' $1
  Goto checkRuntime
FunctionEnd

Section
  SetShellVarContext current
  IfSilent 0 +2
    Call CheckDirectory
  Call EnsureWebView
  ClearErrors
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File "${WORK}/Updater.exe"
  File "${WORK}/QingJu.exe"
  File "${WORK}/qingju.ico"
  File "../../LICENSE"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ; Share the multi-resolution icon across shortcuts and Apps & Features.
  ; This also works while setup is replacing either executable in-place.
  CreateShortcut "$DESKTOP\${APP}.lnk" "$INSTDIR\QingJu.exe" "" "$INSTDIR\qingju.ico" 0
  CreateShortcut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\QingJu.exe" "" "$INSTDIR\qingju.ico" 0
  CreateShortcut "$SMPROGRAMS\卸载${APP}.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\qingju.ico" 0
  WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\qingju.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetOutPath "$TEMP"
  retryDelete:
  ClearErrors
  Delete "$INSTDIR\QingJu.exe"
  Delete "$INSTDIR\Updater.exe"
  ${If} ${Errors}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "请先关闭青橘放映室，再点击重试。" /SD IDCANCEL IDRETRY retryDelete
    Abort
  ${EndIf}
  Delete "$DESKTOP\${APP}.lnk"
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$SMPROGRAMS\卸载${APP}.lnk"
  Delete "$INSTDIR\qingju.ico"
  Delete "$INSTDIR\LICENSE"
  ; The original uninstaller image may still be closing when its temporary
  ; copy starts, especially during a silent uninstall immediately after setup.
  StrCpy $0 0
  retrySelf:
  ClearErrors
  Delete "$INSTDIR\Uninstall.exe"
  ${If} ${Errors}
    IntOp $0 $0 + 1
    ${If} $0 < 50
      Sleep 100
      Goto retrySelf
    ${EndIf}
    Abort "卸载程序仍被占用，请关闭后重试。"
  ${EndIf}
  ; Never recursively delete a user-selected directory.
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd
