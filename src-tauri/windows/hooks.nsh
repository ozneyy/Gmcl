; Hooks NSIS pour Gmcl — ajoute la case à cocher optionnelle
; "Démarrer Gmcl au démarrage de Windows" sur la page de fin de l'installateur
; et nettoie l'entrée registre lors de la désinstallation.

Var GmclAutoStartCheckbox

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW GmclFinishShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE GmclFinishLeave

  Function GmclFinishShow
    ; Crée une case à cocher sous les options existantes (Lancer / Raccourci bureau)
    ${NSD_CreateCheckbox} 120u 150u 195u 12u "Démarrer ${PRODUCTNAME} au démarrage de Windows"
    Pop $GmclAutoStartCheckbox
    SetCtlColors $GmclAutoStartCheckbox "" "${MUI_BGCOLOR}"

    ; Pré-coche si déjà configuré dans HKCU\...\Run
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
    ${If} $0 != ""
      ${NSD_Check} $GmclAutoStartCheckbox
    ${EndIf}
  FunctionEnd

  Function GmclFinishLeave
    ${NSD_GetState} $GmclAutoStartCheckbox $0
    ${If} $0 == ${BST_CHECKED}
      WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe"'
    ${Else}
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
    ${EndIf}
  FunctionEnd
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
!macroend
