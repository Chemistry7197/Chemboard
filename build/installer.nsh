; Eigene Schritte im Installer: immer nur für dein Benutzerkonto, Ordner vor der Installation prüfen.
!include FileFunc.nsh
!include LogicLib.nsh

; Kein Umweg über „für alle Benutzer“, das bräuchte Admin-Rechte
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Die Antwort merkt sich eine kleine Datei. Chemboard richtet das Mikrofon beim ersten Start ein.
!macro customInstall
  ${If} $chemAdmin == "1"
    FileOpen $0 "$INSTDIR\mikrofon-einrichten.txt" w
    FileWrite $0 "1"
    FileClose $0
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Var /GLOBAL chemAdmin
  Var /GLOBAL chemYes
  Page custom chemCheckFolder chemStay
  Page custom chemAdminPage chemAdminLeave

  Function chemAdminPage
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Hast du Admin-Rechte?" "Damit kann Chemboard ein eigenes Mikrofon für Discord und Spiele einrichten."
    nsDialogs::Create 1018
    Pop $1
    ${NSD_CreateRadioButton} 0u 0u 300u 12u "Nein, oder ich weiß es nicht"
    Pop $2
    ${NSD_CreateLabel} 12u 13u 288u 18u "Chemboard wird ganz normal installiert. Das Mikrofon kannst du später noch in den Einstellungen einrichten."
    Pop $1
    ${NSD_CreateRadioButton} 0u 38u 300u 12u "Ja, ich habe Admin-Rechte"
    Pop $chemYes
    ${NSD_CreateLabel} 12u 51u 288u 36u "Beim ersten Start richtet Chemboard ein virtuelles Mikrofon ein. Windows fragt dann einmal nach deiner Erlaubnis, danach ist manchmal ein Neustart nötig."
    Pop $1
    ${NSD_CreateLabel} 0u 96u 300u 36u "Das Mikrofon ist VB-CABLE von VB-Audio (www.vb-cable.com). Es wird dafür aus dem Internet geladen und läuft auf Spendenbasis, jede Unterstützung ist dort willkommen."
    Pop $1
    ${If} $chemAdmin == "1"
      ${NSD_Check} $chemYes
    ${Else}
      ${NSD_Check} $2
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function chemAdminLeave
    ${NSD_GetState} $chemYes $1
    StrCpy $chemAdmin "0"
    ${If} $1 == ${BST_CHECKED}
      StrCpy $chemAdmin "1"
    ${EndIf}
  FunctionEnd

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
