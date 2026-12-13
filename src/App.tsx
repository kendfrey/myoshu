import "./App.css";
import { invoke } from "@tauri-apps/api/core";
import { EventCallback } from "@tauri-apps/api/event";
import { CloseRequestedEvent, DragDropEvent, getCurrentWindow } from "@tauri-apps/api/window";
import { Coord, drawBoard, enableAutoRender, hitTest } from "gomado";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import GameTreeBrowser from "./GameTreeBrowser";
import { useCommands } from "./useCommands";
import { useGameTree } from "./useGameTree";

export default function App()
{
	const {
		gameTree,
		currents,
		currentNodeId,
		getCurrentBoardContents,
		shouldDiscardChanges,
		newGame,
		loadSgf,
		loadFile,
		openFile,
		goToNode,
		makeMove,
		goToStart,
		goToPreviousMove,
		goToNextMove,
		goToEnd,
		goToPreviousBranch,
		goToNextBranch,
		togglePlayer,
		deleteMove,
		shiftToMain,
		shiftLeft,
		shiftRight,
	} = useGameTree();

	const [cursor, setCursor] = useState<Coord>();

	const loadCli = useEffectEvent(async () =>
	{
		const file = await invoke<string | null>("get_cli_arg");
		if (file)
			loadFile(file);
	});
	useEffect(() => void loadCli(), []);

	const onCloseRequested = useEffectEvent(async (event: CloseRequestedEvent) =>
	{
		if (!await shouldDiscardChanges())
			event.preventDefault();
	});
	useEffect(() => effect(getCurrentWindow().onCloseRequested(onCloseRequested)), []);

	const onDragDropEvent: EventCallback<DragDropEvent> = useEffectEvent(async event =>
	{
		if (event.payload.type !== "drop")
			return;

		const file = event.payload.paths[0];
		if (file)
			loadFile(file);
	});
	useEffect(() => effect(getCurrentWindow().onDragDropEvent(onDragDropEvent)), []);

	const onPaste = useEffectEvent(async (event: ClipboardEvent) =>
	{
		const pastedSgf = await event.clipboardData?.files[0]?.text() || event.clipboardData?.getData("text");
		if (pastedSgf)
		{
			event.preventDefault();
			loadSgf(pastedSgf);
		}
	});
	useEffect(() =>
	{
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, []);

	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() =>
	{
		if (canvasRef.current)
			drawBoard(canvasRef.current, getCurrentBoardContents(cursor));
	}, [getCurrentBoardContents, cursor]);

	useEffect(() =>
	{
		if (canvasRef.current)
			return enableAutoRender(canvasRef.current);
	}, []);

	const pass = useCallback(() => makeMove(undefined), [makeMove]);

	useCommands({
		newGame,
		openFile,
		goToStart,
		goToPreviousMove,
		goToNextMove,
		goToEnd,
		goToPreviousBranch,
		goToNextBranch,
		pass,
		togglePlayer,
		deleteMove,
		shiftToMain,
		shiftLeft,
		shiftRight,
	});

	return (
		<main style={{ display: "flex", alignItems: "stretch", height: "100vh" }}>
			<canvas
				ref={canvasRef}
				style={{ flex: "0 1 100vh", minWidth: 0 }}
				onMouseMove={e => setCursor(hitTest(e.currentTarget, e))}
				onMouseLeave={() => setCursor(undefined)}
				onClick={e =>
				{
					const coord = hitTest(e.currentTarget, e);
					if (coord !== undefined)
						makeMove(coord);
				}}
				onWheel={e =>
				{
					if (e.deltaY > 0)
						goToNextMove?.();
					else if (e.deltaY < 0)
						goToPreviousMove?.();
				}}
			></canvas>
			<div
				style={{
					flex: "1 0",
					minWidth: "10rem",
					display: "grid",
					gridTemplateAreas: `"subboard game-tree"`,
					gridTemplateColumns: "1fr fit-content(16rem)",
				}}
			>
				<div style={{ gridArea: "subboard" }}>Hello, World!</div>
				<div style={{ gridArea: "game-tree", overflowX: "auto", overflowY: "scroll" }}>
					<GameTreeBrowser
						gameTree={gameTree}
						currents={currents}
						currentNodeId={currentNodeId}
						setCurrentNodeId={goToNode}
					/>
				</div>
			</div>
		</main>
	);
}

function effect(unlisten: Promise<() => void>)
{
	return () => void unlisten.then(unlistenFn => unlistenFn());
}
