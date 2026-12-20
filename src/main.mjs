import { Widget, Settings } from "@seelen-ui/lib";
import { mount } from "./ui.mjs";

const widget = Widget.getCurrent();
await widget.init({ autoSizeByContent: document.getElementById("root"), useThemes: false });
let locale = navigator.language;
try {
  locale = (await Settings.getAsync()).language || locale;
} catch {
  /* Use the WebView language. */
}
const panel = mount({ locale, hide: () => widget.hide() });
widget.onVisibilityChange((visible) => {
  if (!visible) panel.stop();
});
await widget.ready();
