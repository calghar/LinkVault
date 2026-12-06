// Stands in for the `obsidian` module, which only exists inside the app.
//
// Deliberately minimal: it exists so modules that import obsidian can be loaded, not so
// Obsidian can be simulated. Only pure functions are under test — anything that actually
// calls these would be testing this stub rather than the plugin.

export class TFolder {
	name: string;
	parent: TFolder | null = null;
	children: (TFile | TFolder)[] = [];

	constructor(public path = "") {
		this.name = path.split("/").pop() ?? "";
	}
}

export class TFile {
	name: string;
	basename: string;
	extension: string;
	parent: TFolder | null = null;
	stat = { ctime: 0, mtime: 0, size: 0 };

	constructor(public path = "") {
		this.name = path.split("/").pop() ?? "";
		const dot = this.name.lastIndexOf(".");
		this.basename = dot > 0 ? this.name.slice(0, dot) : this.name;
		this.extension = dot > 0 ? this.name.slice(dot + 1) : "";
	}
}

// Every Notice text, in order — tests assert on it.
export const noticeLog: string[] = [];

export function resetNotices(): void {
	noticeLog.length = 0;
}

export class Notice {
	// eslint-disable-next-line no-unused-vars -- parameter properties are used
	constructor(public message: string, public timeout?: number) {
		noticeLog.push(message);
	}
}

export class App {
	secretStorage = {
		getSecret: (): string | null => "test-key",
		setSecret: (): void => undefined,
	};
}

// Records each Setting built into `rows`; no DOM.
/* eslint-disable no-unused-vars -- parameter properties and handler types below */
export class FakeEl {
	constructor(public rows: Setting[] = []) {}
	addClass(): void {}
	addEventListener(): void {}
}

// Stands in for every component a row adds; keeps the last `onChange` handler for a test to call.
export class FakeComponent {
	onChangeHandler: (value: never) => unknown = () => undefined;
	inputEl = new FakeEl();
	buttonEl = new FakeEl();
	setPlaceholder = (): this => this;
	setValue = (): this => this;
	addOption = (): this => this;
	setIcon = (): this => this;
	setTooltip = (): this => this;
	setDisabled = (): this => this;
	setButtonText = (): this => this;
	setCta = (): this => this;
	onClickHandler: () => unknown = () => undefined;
	onClick = (handler: () => unknown): this => {
		this.onClickHandler = handler;
		return this;
	};
	onChange = (handler: (value: never) => unknown): this => {
		this.onChangeHandler = handler;
		return this;
	};
}

export class Setting {
	name = "";
	desc: unknown = "";
	controlEl = new FakeEl();
	component = new FakeComponent();

	constructor(containerEl: FakeEl) {
		containerEl.rows.push(this);
	}

	setName(name: string): this {
		this.name = name;
		return this;
	}

	setDesc(desc: unknown): this {
		this.desc = desc;
		return this;
	}

	private add = (cb: (component: FakeComponent) => unknown): this => {
		cb(this.component);
		return this;
	};

	addText = this.add;
	addTextArea = this.add;
	addDropdown = this.add;
	addToggle = this.add;
	addButton = this.add;
	addExtraButton = this.add;
}

/* eslint-enable no-unused-vars */

export class Modal {}

// Every suggest modal opened, newest last; a test picks from it.
export const openedModals: unknown[] = [];

// Not generic: src type-checks against the real class, the stub only has to load.
export class FuzzySuggestModal {
	app: App;
	placeholder = "";

	constructor(app: App) {
		this.app = app;
	}

	setPlaceholder(placeholder: string): void {
		this.placeholder = placeholder;
	}

	open(): void {
		openedModals.push(this);
	}
}

// Only a type for getActiveViewOfType; the fake app returns whatever view a test set.
export class MarkdownView {}

// Same split as Obsidian: the subpath keeps its leading "#".
export function parseLinktext(linktext: string): { path: string; subpath: string } {
	const at = linktext.indexOf("#");
	return at === -1
		? { path: linktext, subpath: "" }
		: { path: linktext.slice(0, at), subpath: linktext.slice(at) };
}

export class SecretComponent {
	onChange(): this {
		return this;
	}
}

// Desktop by default; a test sets isMobileApp to simulate the mobile app.
export const Platform = { isMobileApp: false };

export interface StubCommand {
	id: string;
	name: string;
	callback?: () => unknown;
}

export class Plugin {
	data: unknown = null;
	commands: StubCommand[] = [];
	settingTabs: unknown[] = [];

	// eslint-disable-next-line no-unused-vars -- parameter property
	constructor(public app: App) {}

	loadData(): Promise<unknown> {
		return Promise.resolve(this.data);
	}

	saveData(data: unknown): Promise<void> {
		this.data = data;
		return Promise.resolve();
	}

	addCommand(command: StubCommand): void {
		this.commands.push(command);
	}

	addSettingTab(tab: unknown): void {
		this.settingTabs.push(tab);
	}
}

// `update()` only counts calls, so a test can assert the tab asked Obsidian to rebuild.
export class PluginSettingTab {
	updateCalls = 0;

	constructor(
		// eslint-disable-next-line no-unused-vars -- parameter property
		public app: App,
		// eslint-disable-next-line no-unused-vars -- parameter property
		public plugin: unknown
	) {}

	update(): void {
		this.updateCalls++;
	}
}

export interface RequestOptions {
	url: string;
	method?: string;
	headers?: Record<string, string>;
	body?: string;
	throw?: boolean;
}

export interface RequestResponse {
	status: number;
	json?: unknown;
	text?: string;
}

// ESM live binding: a test reassigns this via setRequestUrl and the provider modules see it.
// eslint-disable-next-line no-unused-vars -- type-position parameter name
export let requestUrl: (options: RequestOptions) => Promise<RequestResponse> =
	() => {
		throw new Error("requestUrl was called without a stub");
	};

export function setRequestUrl(
	// eslint-disable-next-line no-unused-vars -- type-position parameter name
	fn: (options: RequestOptions) => Promise<RequestResponse>
): void {
	requestUrl = fn;
}

export function normalizePath(path: string): string {
	return path.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
}
