import { common } from '@kit.AbilityKit';
import { webview } from '@kit.ArkWeb';
import { NativeBridge } from '../bridge/NativeBridge';
import { BRIDGE_PERMISSION, EDITOR_ENTRY, localAsset, NativeReply, replyScript } from '../bridge/Protocol';

@Entry
@Component
struct Index {
  private controller: webview.WebviewController = new webview.WebviewController();
  private bridge: NativeBridge = new NativeBridge(
    (): common.UIAbilityContext => this.getUIContext().getHostContext() as common.UIAbilityContext,
    (reply: NativeReply) => {
      this.controller.runJavaScript(replyScript(reply)).catch(() => {
        console.error('Mermaid Desk could not deliver the file result to the editor');
      });
    }
  );

  build() {
    Column() {
      Web({ src: EDITOR_ENTRY, controller: this.controller })
        .width('100%')
        .height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(false)
        .geolocationAccess(false)
        .javaScriptProxy({
          object: this.bridge,
          permission: BRIDGE_PERMISSION,
          name: 'mermaidNative',
          methodList: ['platform', 'postMessage'],
          controller: this.controller
        })
        // ArkWeb has no built-in window.confirm dialog. A canceled or dismissed
        // prompt must leave the current unsaved document untouched.
        .onConfirm((event) => {
          if (!event) {
            return false;
          }
          this.getUIContext().showAlertDialog({
            title: 'Mermaid Desk',
            message: event.message,
            primaryButton: { value: '取消', action: () => event.result.handleCancel() },
            secondaryButton: { value: '继续', action: () => event.result.handleConfirm() },
            cancel: () => event.result.handleCancel()
          });
          return true;
        })
        .onLoadIntercept((event) => {
          if (!event) {
            return true;
          }
          const asset = localAsset(event.data.getRequestUrl());
          return !asset || (event.data.isMainFrame() && asset.mime !== 'text/html');
        })
        .onInterceptRequest((event) => {
          if (!event) {
            return null;
          }
          const url = event.request.getRequestUrl();
          if (url.startsWith('data:') || url.startsWith('blob:')) {
            return null;
          }
          const asset = localAsset(url);
          const response = new WebResourceResponse();
          if (asset) {
            response.setResponseData($rawfile(asset.path));
            response.setResponseMimeType(asset.mime);
            response.setResponseCode(200);
            response.setReasonMessage('OK');
          } else {
            response.setResponseData('');
            response.setResponseMimeType('text/plain');
            response.setResponseCode(404);
            response.setReasonMessage('Not Found');
          }
          response.setResponseEncoding('utf-8');
          response.setResponseIsReady(true);
          return response;
        })
    }
    .width('100%')
    .height('100%')
  }
}
