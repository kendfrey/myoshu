import { Coord, drawBoard, enableAutoRender, hitTest } from "gomado";
import { useEffect, useRef, useState } from "react";
import GameTreeBrowser from "./GameTreeBrowser";
import { useGameTree } from "./useGameTree";
import "./App.css";

export default function App()
{
	const {
		gameTree,
		currents,
		currentNodeId,
		getCurrentBoardContents,
		loadSgf,
		navigate,
		goToNode,
		makeMove,
		deleteCurrentNode,
	} = useGameTree();

	const [cursor, setCursor] = useState<Coord>();

	useEffect(() =>
	{
		function onPaste(e: ClipboardEvent)
		{
			const pastedText = e.clipboardData?.getData("text");
			if (pastedText)
				loadSgf(pastedText);
		}

		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, [loadSgf]);

	useEffect(() =>
	{
		function onKeyDown(e: KeyboardEvent)
		{
			switch (e.key)
			{
				case "Backspace":
					deleteCurrentNode();
					break;
			}
		}

		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [deleteCurrentNode]);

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
				onWheel={e => navigate(Math.sign(e.deltaY) as 1 | -1 | 0)}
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
