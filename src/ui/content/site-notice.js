/* global document, setTimeout */

export function showSiteNotice(message, error = false, persistent = false) {
	// Prevent the previous success message from covering the capture progress.
	document.querySelectorAll("singlefile-rule-notice.single-file-ui-element").forEach(notice => notice.remove());
	const bar = document.createElement(error ? "singlefile-error-bar" : "singlefile-rule-notice");
	bar.className = "single-file-ui-element";
	bar.style.cssText = "all:initial;position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:12px 18px;border-radius:8px;color:white;font:14px/1.5 system-ui;overflow-wrap:anywhere;cursor:pointer";
	bar.style.background = error ? "#98271e" : "#07674c";
	bar.setAttribute("role", error ? "alert" : "status");
	bar.textContent = "SingleFile · " + message + "  ×";
	bar.onclick = () => bar.remove();
	document.documentElement.append(bar);
	if (!persistent) {
		setTimeout(() => bar.remove(), error ? 12000 : 2500);
	}
	return bar;
}
