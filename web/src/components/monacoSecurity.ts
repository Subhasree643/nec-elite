import type { OnMount } from '@monaco-editor/react';

/**
 * Configures Monaco Editor inside proctored assessments/contests to block context menu,
 * Cmd/Ctrl+C, Cmd/Ctrl+V, and Cmd/Ctrl+X directly inside the editor canvas.
 */
export const disableMonacoClipboardOnMount: OnMount = (editor, monaco) => {
  editor.updateOptions({
    contextmenu: false,
  });

  const blockAction = () => undefined;
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyC, blockAction);
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyV, blockAction);
  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyX, blockAction);

  editor.onKeyDown((e) => {
    if ((e.ctrlKey || e.metaKey) && [monaco.KeyCode.KeyC, monaco.KeyCode.KeyV, monaco.KeyCode.KeyX].includes(e.keyCode)) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
};
