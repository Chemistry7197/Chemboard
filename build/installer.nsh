; Eigene Schritte im Installer: immer nur für dein Benutzerkonto, Ordner vor der Installation prüfen.
!include FileFunc.nsh
!include LogicLib.nsh

; Kein Umweg über „für alle Benutzer“, das bräuchte Admin-Rechte
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customPageAfterChangeDir
  Page custom chemCheckFolder chemStay

  ; $0 = "1", wenn im Ordner $INSTDIR schon fremde Dateien liegen
  Function chemForeignFiles
    StrCpy $0 "0"
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      Return
    ${EndIf}
    FindFirst $1 $2 "$INSTDIR\*.*"
    ${DoWhile} $2 != ""
      ${If} $2 != "."
      ${AndIf} $2 != ".."
        StrCpy $0 "1"
        ${ExitDo}
      ${EndIf}
      FindNext $1 $2
    ${Loop}
    FindClose $1
  FunctionEnd

  Function chemCheckFolder
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    ; Chemboard bekommt immer einen eigenen Ordner. Beim Deinstallieren wird er komplett gelöscht,
    ; deshalb dürfen dort keine fremden Dateien liegen.
    ${GetFileName} "$INSTDIR" $0
    ${If} $0 != "${APP_FILENAME}"
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${EndIf}
    Call chemForeignFiles
    ${If} $0 == "1"
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
      Call chemForeignFiles
    ${EndIf}
    StrCpy $3 "In diesem Ordner liegen schon andere Dateien:"
    ${If} $0 == "0"
      StrCpy $3 "In diesen Ordner darfst du ohne Admin-Rechte nicht schreiben:"
      ClearErrors
      CreateDirectory "$INSTDIR"
      FileOpen $1 "$INSTDIR\chemboard-test.tmp" w
      ${IfNot} ${Errors}
        FileClose $1
        Delete "$INSTDIR\chemboard-test.tmp"
        Abort ; alles gut, weiter zur Installation
      ${EndIf}
      RMDir "$INSTDIR"
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Anderer Ordner nötig" "Hier kann Chemboard nicht installiert werden."
    nsDialogs::Create 1018
    Pop $1
    ${NSD_CreateLabel} 0u 0u 300u 60u "$3$\r$\n$\r$\n$INSTDIR$\r$\n$\r$\nKlick auf „Zurück“ und wähle einen anderen Ordner."
    Pop $1
    GetDlgItem $1 $HWNDPARENT 1
    EnableWindow $1 0
    nsDialogs::Show
  FunctionEnd

  Function chemStay
    Abort
  FunctionEnd
!macroend
