; Ganchos del instalador NSIS de treedots.
;
; El casillero "Crear acceso directo en el escritorio" de la última página a veces no
; creaba el ícono (instalación por usuario). Lo reemplazamos por una función propia,
; simple y directa, que crea el acceso directo en el escritorio del usuario.
!macro NSIS_HOOK_PREFINISHPAGE
  !ifdef MUI_FINISHPAGE_SHOWREADME_FUNCTION
    !undef MUI_FINISHPAGE_SHOWREADME_FUNCTION
  !endif
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION TreedotsDesktopShortcut
  Function TreedotsDesktopShortcut
    SetShellVarContext current
    Delete "$DESKTOP\${PRODUCTNAME}.lnk"
    CreateShortCut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0
  FunctionEnd
!macroend
