import { Menu, MenuItem } from "@tauri-apps/api/menu";
import { getCurrentWindow, PhysicalSize } from "@tauri-apps/api/window";
import { BaseDirectory, readTextFile } from "@tauri-apps/plugin-fs";
import { filename } from "@tauri-apps/plugin-window-state";
import { useEffect } from "react";

interface Command
{
	accelerator?: string;
	menuItem: MenuItem;
	action?: () => void;
}

async function cmd(text: string, accelerator?: string): Promise<Command>
{
	const command: Command = {
		accelerator,
		menuItem: await MenuItem.new({
			text,
			accelerator,
			enabled: false,
			action: () => command.action?.(),
		}),
	};
	return command;
}

const commands = {
	newGame: await cmd("New", "CmdOrCtrl+N"),
	openFile: await cmd("Open...", "CmdOrCtrl+O"),
	saveFile: await cmd("Save", "CmdOrCtrl+S"),
	saveAs: await cmd("Save As...", "CmdOrCtrl+Shift+S"),
	goToStart: await cmd("Go To Start", "Home"),
	goToPreviousMove: await cmd("Go To Previous Move", "ArrowUp"),
	goToNextMove: await cmd("Go To Next Move", "ArrowDown"),
	goToEnd: await cmd("Go To End", "End"),
	goToPreviousBranch: await cmd("Go To Previous Branch", "ArrowLeft"),
	goToNextBranch: await cmd("Go To Next Branch", "ArrowRight"),
	pass: await cmd("Pass", "P"),
	togglePlayer: await cmd("Toggle Player", "T"),
	deleteMove: await cmd("Delete Move", "Backspace"),
	shiftToMain: await cmd("Shift To Main", "CmdOrCtrl+Shift+ArrowLeft"),
	shiftLeft: await cmd("Shift Left", "CmdOrCtrl+ArrowLeft"),
	shiftRight: await cmd("Shift Right", "CmdOrCtrl+ArrowRight"),
} as const;

const keyMappings = new Map(
	Object.values(commands).filter(c => c.accelerator).map(c => [c.accelerator!.toLowerCase(), c]),
);

const menu = await Menu.new({
	items: [
		{
			text: "File",
			items: [
				commands.newGame.menuItem,
				commands.openFile.menuItem,
				{ text: "Paste SGF", item: "Paste" },
				{ item: "Separator" },
				commands.saveFile.menuItem,
				commands.saveAs.menuItem,
				{ text: "Copy SGF", item: "Copy" },
			],
		},
		{
			text: "Edit",
			items: [
				commands.goToStart.menuItem,
				commands.goToPreviousMove.menuItem,
				commands.goToNextMove.menuItem,
				commands.goToEnd.menuItem,
				commands.goToPreviousBranch.menuItem,
				commands.goToNextBranch.menuItem,
				{ item: "Separator" },
				commands.pass.menuItem,
				commands.togglePlayer.menuItem,
				commands.deleteMove.menuItem,
				{ item: "Separator" },
				commands.shiftToMain.menuItem,
				commands.shiftLeft.menuItem,
				commands.shiftRight.menuItem,
			],
		},
	],
});

await menu.setAsAppMenu();

// Workaround for https://github.com/tauri-apps/plugins-workspace/issues/2733
try
{
	const window = getCurrentWindow();
	if (!await window.isMaximized() && !await window.isFullscreen())
	{
		const savedSettings = JSON.parse(await readTextFile(await filename(), { baseDir: BaseDirectory.AppConfig }));
		await window.setSize(new PhysicalSize(savedSettings[window.label].width, savedSettings[window.label].height));
	}
}
catch (e)
{
	console.warn(e);
}

export function useCommands(handlers: { [key in keyof typeof commands]: (() => void) | undefined })
{
	useEffect(() =>
	{
		for (const idStr in commands)
		{
			const id = idStr as keyof typeof commands;
			const command = commands[id];
			const handler = handlers[id];
			if (handler !== command.action)
			{
				command.menuItem.setEnabled(handler !== undefined);
				command.action = handler;
			}
		}
	}, [handlers]);

	useEffect(() =>
	{
		function onKeyDown(e: KeyboardEvent)
		{
			let accelerator = e.key;
			if (e.shiftKey)
				accelerator = "Shift+" + accelerator;
			if (e.altKey)
				accelerator = "Alt+" + accelerator;
			if (e.ctrlKey || e.metaKey)
				accelerator = "CmdOrCtrl+" + accelerator;

			const command = keyMappings.get(accelerator.toLowerCase());
			if (command !== undefined)
			{
				command.action?.();
				e.preventDefault();
			}
		}

		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);
}
