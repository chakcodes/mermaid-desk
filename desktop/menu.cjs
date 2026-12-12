'use strict'

module.exports = function menuTemplate(mac, send) {
  const item = (label, action, accelerator) => ({ label, accelerator, click: () => send(action) })
  const separator = { type: 'separator' }
  return [
    ...(mac ? [{ role: 'appMenu' }] : []),
    {
      label: '文件',
      submenu: [
        item('新建', 'new', 'CmdOrCtrl+N'),
        item('打开…', 'open', 'CmdOrCtrl+O'),
        separator,
        item('保存', 'save', 'CmdOrCtrl+S'),
        item('另存为…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        separator,
        item('导出 SVG…', 'svg', 'CmdOrCtrl+Shift+E'),
        item('导出 PNG…', 'png', 'CmdOrCtrl+Alt+E'),
        item('复制图片', 'copyImage', 'CmdOrCtrl+Shift+C'),
        separator,
        { role: 'close', label: '关闭窗口' },
        ...(!mac ? [{ role: 'quit', label: '退出' }] : [])
      ]
    },
    {
      label: '编辑',
      submenu: [
        item('撤销', 'undo', 'CmdOrCtrl+Z'),
        item('重做', 'redo', mac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
        separator,
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' }
      ]
    },
    {
      label: '视图',
      submenu: [
        { role: 'zoomIn', label: '放大界面' },
        { role: 'zoomOut', label: '缩小界面' },
        { role: 'resetZoom', label: '实际大小' },
        separator,
        { role: 'togglefullscreen', label: '切换全屏' }
      ]
    },
    { label: '窗口', role: 'windowMenu' }
  ]
}
