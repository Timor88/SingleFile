import { fileURLToPath } from "node:url";

// Observe the core's actual selection on its working document. A preflight
// query on the live tab can disagree after serialization or lazy loading.
const helper = fileURLToPath(new globalThis.URL("./src/core/common/site-rules.js", import.meta.url));

const linuxDo = fileURLToPath(new globalThis.URL("./src/core/common/linux-do-document.js", import.meta.url));

export default {
	name: "single-file-site-selection",
	transform(code, id) {
		if (id.replaceAll("\\", "/").endsWith("/single-file-core/core/index.js")) {
			const query = "selectedElements = Array.from(this.doc.body.querySelectorAll(this.options.selectedElementsSelector));";
			const loaded = "await this.processor.loadPage(this.options.content);";
			const serialize = "let content = util.serialize(this.doc, this.options.compressHTML);";
			if ([loaded, query, serialize].some(anchor => code.split(anchor).length != 2)) {
				this.error("Check SingleFile core loadPage(), selectElements() and getPageData() before updating the site selection integration.");
			}
			// Run on the detached copy, before SingleFile processes CSS and images.
			const populate = `if (this.root && this.options.linuxDoPrepare) {
				try {
					this.options.linuxDoPrepare(this.processor.doc, this.options);
				} catch (error) {
					if (this.options.doc) util.postProcessDoc(this.options.doc, this.markedElements, this.invalidElements);
					throw error;
				} finally {
					delete this.options.linuxDoPrepare;
				}
			}`;
			const hook = "if (this.options.siteSelectorMatched === false) this.options.siteSelectorMatched = filterSiteSelection(selectedElements, this.options.centerContent);";
			const check = "if (this.options.rootDocument && this.options.centerContent && this.options.siteSelectorMatched) centerSiteSelection(this.doc);\nif (this.options.rootDocument && this.options.linuxDoExpected) checkLinuxDoDocument(this.doc, this.options);";
			return "import { filterSiteSelection, centerSiteSelection } from " + JSON.stringify(helper) + ";\n" +
				"import { checkLinuxDoDocument } from " + JSON.stringify(linuxDo) + ";\n" +
				code.replace(loaded, loaded + "\n" + populate).replace(query, query + "\n" + hook).replace(serialize, check + "\n" + serialize);
		}
	}
};
