import Board from "@sabaki/go-board";
import GameTree, { NodeObject } from "@sabaki/immutable-gametree";
import { parse, parseCompressedVertices, parseVertex } from "@sabaki/sgf";
import { BoardContents, Coord, drawBoard, enableAutoRender, hitTest } from "gomado";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import GameTreeBrowser from "./GameTreeBrowser";
import "./App.css";

const EMPTY = 0;
const BLACK = 1;
const WHITE = -1;

interface BoardState
{
	board: Board;
	toMove: number;
	lastMove?: [Coord, string];
}

export default function App()
{
	const [gameTree, setGameTree] = useState(new GameTree());
	const [currents, setCurrents] = useState<Record<number, number>>({});
	const [currentNode, setCurrentNode] = useState(gameTree.root.id);
	const [cursor, setCursor] = useState<Coord>();

	const boardState = useMemo(() =>
	{
		const boardState = new Map<number, BoardState>();
		for (const node of gameTree.listNodes())
		{
			if (node.parentId === null)
			{
				const board = Board.fromDimensions(...sgfToDimensions(node.data.SZ?.[0]));
				const toMove = doSetup(board, node) ?? BLACK;
				boardState.set(node.id, { board, toMove });
			}
			else
			{
				const parentState = boardState.get(node.parentId)!;
				let board = parentState.board.clone();
				let toMove = doSetup(board, node);
				let lastMove: [Coord, string] | undefined = undefined;

				if (node.data.B?.[0] !== undefined)
				{
					if (node.data.B[0])
					{
						const vertex = parseVertex(node.data.B[0]);
						board = board.makeMove(BLACK, vertex);
						lastMove = [vertex, "black"];
					}
					toMove ??= WHITE;
				}
				if (node.data.W?.[0] !== undefined)
				{
					if (node.data.W[0])
					{
						const vertex = parseVertex(node.data.W[0]);
						board = board.makeMove(WHITE, vertex);
						lastMove = [vertex, "white"];
					}
					toMove ??= BLACK;
				}

				toMove ??= parentState.toMove;
				boardState.set(node.id, { board, toMove, lastMove });
			}
		}
		return boardState;
	}, [gameTree]);

	const currentBoardContents = useMemo(() =>
	{
		const node = gameTree.get(currentNode)!;
		const { board, lastMove } = boardState.get(currentNode)!;
		const contents: BoardContents = {
			width: board.width,
			height: board.height,
			stones: [],
			lastMove: lastMove?.[0],
		};

		for (let y = 0; y < board.height; y++)
		{
			for (let x = 0; x < board.width; x++)
			{
				const sign = board.get([x, y]);
				if (sign !== EMPTY)
					contents.stones.push([[x, y], sign === WHITE ? "white" : "black"]);
			}
		}

		const nextNode = gameTree.navigate(currentNode, 1, currents);
		if (nextNode !== null)
			contents.nextMove = boardState.get(nextNode.id)!.lastMove;

		contents.arrows = node.data.AR?.map(arrow => arrow.split(":").map(parseVertex) as [Coord, Coord]);
		contents.lines = node.data.LN?.map(line => line.split(":").map(parseVertex) as [Coord, Coord]);

		const circles = node.data.CR?.map(point => [parseVertex(point), "circle"] satisfies [Coord, string]) ?? [];
		const crosses = node.data.MA?.map(point => [parseVertex(point), "cross"] satisfies [Coord, string]) ?? [];
		const squares = node.data.SQ?.map(point => [parseVertex(point), "square"] satisfies [Coord, string]) ?? [];
		const triangles = node.data.TR?.map(point => [parseVertex(point), "triangle"] satisfies [Coord, string]) ?? [];
		const labels = node.data.LB?.map(label =>
		{
			const [point, text] = label.split(":", 2);
			return [parseVertex(point), text] satisfies [Coord, string];
		}) ?? [];
		contents.labels = [...circles, ...crosses, ...squares, ...triangles, ...labels];

		return contents;
	}, [boardState, currentNode, currents, gameTree]);

	function tryLoadSgf(sgfText: string)
	{
		const getId = (id => () => id++)(0);
		const roots = parse(sgfText, { getId });
		if (roots.length > 0)
		{
			const gameTree = new GameTree({ root: roots[0], getId });
			setGameTree(gameTree);
			setCurrents({});
			setCurrentNode(gameTree.root.id);
		}
	}

	useEffect(() =>
	{
		function onPaste(e: ClipboardEvent)
		{
			const pastedText = e.clipboardData?.getData("text");
			if (pastedText)
				tryLoadSgf(pastedText);
		}

		window.addEventListener("paste", onPaste);
		return () => window.removeEventListener("paste", onPaste);
	}, []);

	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() =>
	{
		if (canvasRef.current)
		{
			const contents = { ...currentBoardContents };
			const state = boardState.get(currentNode)!;
			if (cursor && state.board.get(cursor) === EMPTY)
				contents.cursor = [cursor, state.toMove === WHITE ? "white" : "black"];

			drawBoard(canvasRef.current, contents);
		}
	}, [boardState, currentBoardContents, currentNode, cursor]);

	useEffect(() =>
	{
		if (canvasRef.current)
			return enableAutoRender(canvasRef.current);
	}, []);

	function navigate(direction: number)
	{
		setCurrentNode(currentNode =>
		{
			const nextNode = gameTree.navigate(currentNode, direction, currents);
			return nextNode?.id ?? currentNode;
		});
	}

	const setCurrentNodeWithCurrents = useCallback((nodeId: number) =>
	{
		setCurrentNode(nodeId);
		setCurrents(currents =>
		{
			const newCurrents = { ...currents };
			const nodes = [...gameTree.listNodesVertically(nodeId, -1, currents)]
				.map(node => node.id);
			for (let i = 0; i < nodes.length - 1; i++)
				newCurrents[nodes[i + 1]] = nodes[i];
			return newCurrents;
		});
	}, [gameTree, setCurrentNode, setCurrents]);

	return (
		<main
			style={{ display: "flex", alignItems: "stretch", height: "100vh" }}
		>
			<canvas
				ref={canvasRef}
				style={{ flex: "0 1 100vh", minWidth: 0 }}
				onMouseMove={e => setCursor(hitTest(e.currentTarget, e))}
				onMouseLeave={() => setCursor(undefined)}
				onWheel={e => navigate(Math.sign(e.deltaY))}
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
						currentNode={currentNode}
						setCurrentNode={setCurrentNodeWithCurrents}
					/>
				</div>
			</div>
		</main>
	);
}

function sgfToDimensions(sz: string | undefined): [number, number]
{
	if (!sz)
		return [19, 19];

	const [width, height] = sz.split(":").map(Number);
	return [width, height ?? width];
}

function doSetup(board: Board, node: NodeObject): number | undefined
{
	for (const vertex of node.data.AE?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, EMPTY);
	for (const vertex of node.data.AB?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, BLACK);
	for (const vertex of node.data.AW?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, WHITE);

	if (node.data.PL?.[0])
		return node.data.PL[0] === "W" ? WHITE : BLACK;
	else
		return undefined;
}
