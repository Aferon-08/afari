!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

!define AFARI_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"

Name "${PRODUCT_NAME}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
ShowInstDetails show
ShowUninstDetails show

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro addLangs

Function .onInit
  ${IfNot} ${IsNativeAMD64}
    MessageBox MB_OK|MB_ICONSTOP "Afari requires Windows x64."
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
  ${If} ${FileExists} "$INSTDIR\*.*"
  ${AndIfNot} ${FileExists} "$INSTDIR\Uninstall Afari.exe"
    MessageBox MB_OK|MB_ICONSTOP "The Afari installation directory already contains files."
    SetErrorLevel 1
    Abort
  ${EndIf}
FunctionEnd

Section "Afari"
  InitPluginsDir
  File /oname=$PLUGINSDIR\afari-x64.zip "${APP_64}"

  CreateDirectory "$PLUGINSDIR\payload"
  nsisunz::Unzip "$PLUGINSDIR\afari-x64.zip" "$PLUGINSDIR\payload"
  Pop $0
  ${If} $0 != "success"
    MessageBox MB_OK|MB_ICONSTOP "Could not extract Afari."
    SetErrorLevel 1
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$PLUGINSDIR\payload\${PRODUCT_FILENAME}.exe"
    MessageBox MB_OK|MB_ICONSTOP "Could not extract Afari."
    SetErrorLevel 1
    Abort
  ${EndIf}

  ClearErrors
  SetOutPath "$INSTDIR"
  CopyFiles /SILENT "$PLUGINSDIR\payload\*" "$INSTDIR"
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "Could not install Afari. Close the browser before running the installer."
    SetErrorLevel 1
    Abort
  ${EndIf}

  WriteUninstaller "$INSTDIR\Uninstall Afari.exe"
  CreateShortcut "$SMPROGRAMS\Afari.lnk" "$INSTDIR\${PRODUCT_FILENAME}.exe"
  CreateShortcut "$DESKTOP\Afari.lnk" "$INSTDIR\${PRODUCT_FILENAME}.exe"
  WriteRegStr HKCU "${AFARI_UNINSTALL}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${AFARI_UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${AFARI_UNINSTALL}" "DisplayIcon" "$INSTDIR\${PRODUCT_FILENAME}.exe"
  WriteRegStr HKCU "${AFARI_UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${AFARI_UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall Afari.exe"'
  WriteRegDWORD HKCU "${AFARI_UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${AFARI_UNINSTALL}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  ${If} $INSTDIR != "$LOCALAPPDATA\Programs\${PRODUCT_NAME}"
    SetErrorLevel 1
    Abort
  ${EndIf}
  Delete "$SMPROGRAMS\Afari.lnk"
  Delete "$DESKTOP\Afari.lnk"
  DeleteRegKey HKCU "${AFARI_UNINSTALL}"
  RMDir /r "$INSTDIR"
SectionEnd
