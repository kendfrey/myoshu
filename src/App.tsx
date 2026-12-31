import "./App.css";
import { invoke } from "@tauri-apps/api/core";
import { EventCallback } from "@tauri-apps/api/event";
import { basename } from "@tauri-apps/api/path";
import { CloseRequestedEvent, DragDropEvent, getCurrentWindow } from "@tauri-apps/api/window";
import { Coord, drawBoard, enableAutoRender, hitTest } from "gomado";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import GameTreeBrowser from "./GameTreeBrowser";
import { useCommands } from "./useCommands";
import { BLACK, useGameTree, WHITE } from "./useGameTree";

export default function App()
{
	const {
		gameTree,
		file,
		currents,
		currentNodeId,
		blackCaptures,
		whiteCaptures,
		moveNumber,
		toMove,
		getCurrentBoardContents,
		shouldDiscardChanges,
		newGame,
		loadSgf,
		loadFile,
		openFile,
		getSgf,
		saveFile,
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

	const rootNodeData = gameTree.root.data;
	const currentNodeData = gameTree.get(currentNodeId)!.data;

	const [cursor, setCursor] = useState<Coord>();

	useEffect(() =>
	{
		(async () =>
		{
			let title = "Myoshu";
			const black = rootNodeData.PB?.[0];
			const white = rootNodeData.PW?.[0];
			if (black && white)
				title = `${black} vs. ${white} - ${title}`;
			if (file)
				title = `${await basename(file)} - ${title}`;
			getCurrentWindow().setTitle(title);
		})();
	}, [rootNodeData, file]);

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
			loadSgf(pastedSgf, undefined);
		}
	});
	useEffect(() =>
	{
		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, []);

	const onCopy = useEffectEvent((event: ClipboardEvent) =>
	{
		if (window.getSelection()?.isCollapsed === false)
			return;

		event.preventDefault();
		event.clipboardData?.setData("text", getSgf());
	});
	useEffect(() =>
	{
		window.addEventListener("copy", onCopy);
		return () => window.removeEventListener("copy", onCopy);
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

	const subboardCanvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() =>
	{
		if (subboardCanvasRef.current)
			drawBoard(subboardCanvasRef.current, getCurrentBoardContents(undefined), { coordsLocation: "none" });
	}, [getCurrentBoardContents]);

	useEffect(() =>
	{
		if (subboardCanvasRef.current)
			return enableAutoRender(subboardCanvasRef.current);
	}, []);

	const blackStoneCanvasRef = useRef<HTMLCanvasElement>(null);
	const whiteStoneCanvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() =>
	{
		if (blackStoneCanvasRef.current)
			drawPlayerIndicator(blackStoneCanvasRef.current, "black", blackCaptures);
	}, [blackCaptures]);

	useEffect(() =>
	{
		if (whiteStoneCanvasRef.current)
			drawPlayerIndicator(whiteStoneCanvasRef.current, "white", whiteCaptures);
	}, [whiteCaptures]);

	const saveAs = useCallback(() => saveFile(true), [saveFile]);
	const pass = useCallback(() => makeMove(undefined), [makeMove]);

	useCommands({
		newGame,
		openFile,
		saveFile,
		saveAs,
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
		<main
			className="flex-row"
			style={{ height: "100vh" }}
			onWheel={e =>
			{
				if (e.deltaY > 0)
					goToNextMove?.();
				else if (e.deltaY < 0)
					goToPreviousMove?.();
			}}
		>
			<canvas
				ref={canvasRef}
				style={{ flex: "3", maxWidth: "100vh" }}
				onMouseMove={e => setCursor(hitTest(e.currentTarget, e))}
				onMouseLeave={() => setCursor(undefined)}
				onClick={e =>
				{
					const coord = hitTest(e.currentTarget, e);
					if (coord !== undefined)
						makeMove(coord);
				}}
			></canvas>
			<div style={{ width: "4rem", backgroundColor: "maroon" }}>
				TODO: eval bar
			</div>
			<div className="flex-column" style={{ flex: "2" }}>
				<div className="flex-row" style={{ flex: "4" }}>
					<div className="flex-column" style={{ flex: "1" }}>
						<div id="info-panel" className="flex-column">
							<div className="flex-row player-info">
								<canvas ref={blackStoneCanvasRef}></canvas>
								<span className={toMove === BLACK ? "to-move" : ""}>
									{rootNodeData.PB?.[0] ?? "Black"}
								</span>
							</div>
							<div className="flex-row player-info">
								<canvas ref={whiteStoneCanvasRef}></canvas>
								<span className={toMove === WHITE ? "to-move" : ""}>
									{rootNodeData.PW?.[0] ?? "White"}
								</span>
							</div>
							<span>
								Move {moveNumber}
								{(currentNodeData.B?.[0] ?? currentNodeData.W?.[0]) === "" ? " (pass)" : ""}
							</span>
							{currentNodeData?.C?.[0] && (
								<span style={{ marginTop: "auto" }}>{currentNodeData.C[0]}</span>
							)}
						</div>
						<canvas
							ref={subboardCanvasRef}
							style={{ aspectRatio: "1 / 1", width: "round(down, min(100%, 40vh), 1px)" }}
						></canvas>
					</div>
					<div
						style={{ flex: "1", maxWidth: "max-content", overflowX: "auto", overflowY: "scroll" }}
						onWheel={e => e.stopPropagation()}
					>
						<GameTreeBrowser
							gameTree={gameTree}
							currents={currents}
							currentNodeId={currentNodeId}
							setCurrentNodeId={goToNode}
						/>
					</div>
				</div>
				<div style={{ flex: "1", backgroundColor: "green" }}>
					TODO: history graph
				</div>
			</div>
		</main>
	);
}

function effect(unlisten: Promise<() => void>)
{
	return () => void unlisten.then(unlistenFn => unlistenFn());
}

function drawPlayerIndicator(canvas: HTMLCanvasElement, colour: string, captures: number)
{
	const labels: [Coord, string][] = captures > 0 ? [[[0, 0], String(captures)]] : [];
	drawBoard(
		canvas,
		{ width: 1, height: 1, stones: [[[0, 0], colour]], labels },
		{ backgroundColour: "transparent", woodColour: null, coordsLocation: "none", shadows: false },
	);
}
