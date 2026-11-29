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

// Records what the settings tab renders into `rows`, shared by every child element; no DOM.
/* eslint-disable no-unused-vars -- parameter properties and handler types below */
export class FakeEl {
	constructor(public rows: Setting[] = []) {}
	addClass(): void {}
	addEventListener(): void {}
	empty(): void {
		this.rows.length = 0;
	}
	createEl(): FakeEl {
		return new FakeEl(this.rows);
	}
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
	onClick = (): this => this;
	onChange = (handler: (value: never) => unknown): this => {
		this.onChangeHandler = handler;
		return this;
	};
}

export class Setting {
	name = "";
	desc: unknown = "";
	heading = false;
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

	setHeading(): this {
		this.heading = true;
		return this;
	}

	private add(cb: (component: FakeComponent) => unknown): this {
		cb(this.component);
		return this;
	}

	addText = this.add;
	addTextArea = this.add;
	addDropdown = this.add;
	addToggle = this.add;
	addButton = this.add;
	addExtraButton = this.add;
}

/* eslint-enable no-unused-vars */

export class Modal {}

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

// Has no `update()`, like Obsidian before 1.13; a test assigns one to simulate 1.13.
export class PluginSettingTab {
	containerEl = new FakeEl();

	constructor(
		// eslint-disable-next-line no-unused-vars -- parameter property
		public app: App,
		// eslint-disable-next-line no-unused-vars -- parameter property
		public plugin: unknown
	) {}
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
