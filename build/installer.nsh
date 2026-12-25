; Included automatically by electron-builder (build/installer.nsh).

; When the previous version's uninstaller fails during an upgrade, electron-builder's
; default check shows "uninstall failed" in a message box with no silent default. NSIS
; shows such boxes even under /S, so a silent update (--updated /S, run by the update
; helper) waits forever on a dialog nobody may see. Keep the same check and message,
; but let silent runs exit with code 2 so the helper can retry or report the failure.
!macro latexdoUninstallCheck
  ${if} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${elseif} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endif}
!macroend

!macro customUnInstallCheck
  !insertmacro latexdoUninstallCheck
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro latexdoUninstallCheck
!macroend

; electron-builder's own check stops the running app with Stop-Process, even on its first
; "polite" try, so LatexDo never saves its open files. LatexDo 1 for Windows is updated by
; running this installer by hand, usually with LatexDo still open. Close its window
; instead, as the user would, and wait: LatexDo saves, then quits. While a window is still
; open (a file could not be saved, or a dialog waits), ask the user; never stop it.
; An automatic update (--updated) has already closed LatexDo and keeps the default check,
; which also clears leftover processes without a window.
!include "getProcessInfo.nsh"
Var pid
Var latexdoCloseStart
Var latexdoResult

; Asks LatexDo to close and waits up to 15 seconds, by the clock: each check can take
; seconds on a slow PC. $R0 is 0 if it is still running.
!macro latexdoCloseWindows
  nsExec::Exec `"$CmdPath" /C taskkill /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
  Pop $latexdoResult
  System::Call 'kernel32::GetTickCount()i.s'
  Pop $latexdoCloseStart
  ${do}
    Sleep 500
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    System::Call 'kernel32::GetTickCount()i.s'
    Pop $latexdoResult
    IntOp $latexdoResult $latexdoResult - $latexdoCloseStart
    ${if} $R0 != 0
    ${orIf} $latexdoResult >= 15000
      ${exitDo}
    ${endIf}
  ${loop}
!macroend

; Sets _RETURN to 0 while LatexDo has a window open.
!macro latexdoFindWindow _RETURN
  nsExec::Exec `"$PowerShellPath" -NoProfile -C "if (Get-Process -Name '${PRODUCT_FILENAME}' -ErrorAction SilentlyContinue | ? {$$_.MainWindowHandle -ne 0}) { exit 0 } else { exit 1 }"`
  Pop ${_RETURN}
!macroend

; Windows opens a question behind the window in use, even with MB_TOPMOST, when the user
; went back to LatexDo or the browser while the installer started. Keep the installer
; itself above other windows while it asks. _AFTER: -1 is topmost, -2 is normal again.
!macro latexdoOnTop _AFTER
  ; 0x13: keep the size and position, and do not take the keyboard.
  System::Call 'user32::SetWindowPos(p $HWNDPARENT, p ${_AFTER}, i 0, i 0, i 0, i 0, i 0x13)'
!macroend

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  ${ifNot} ${isUpdated}
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
    ${if} $R0 == 0
      !insertmacro latexdoOnTop -1
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION|MB_SETFOREGROUND|MB_TOPMOST "$(appRunning)" /SD IDOK IDOK +2
      Quit
      !insertmacro latexdoOnTop -2
      DetailPrint "$(appClosing)"
      !insertmacro latexdoCloseWindows
      ${ifNot} ${Silent}
        ${while} $R0 == 0
          !insertmacro latexdoFindWindow $latexdoResult
          ${if} $latexdoResult != 0
            ; Only processes without a window are left: nothing to save.
            !insertmacro KILL_PROCESS "${APP_EXECUTABLE_FILENAME}" 1
            Sleep 1000
            ${exitWhile}
          ${endIf}
          !insertmacro latexdoOnTop -1
          MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION|MB_SETFOREGROUND|MB_TOPMOST "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
          Quit
          !insertmacro latexdoOnTop -2
          !insertmacro latexdoCloseWindows
        ${endWhile}
      ${endIf}
    ${endIf}
  ${endIf}
  !insertmacro _CHECK_APP_RUNNING
!macroend
