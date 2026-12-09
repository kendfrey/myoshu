import Board from "@sabaki/go-board";
import GameTree, { type NodeObject } from "@sabaki/immutable-gametree";
import { parse, parseCompressedVertices, parseVertex, stringifyVertex } from "@sabaki/sgf";
import { confirm } from "@tauri-apps/plugin-dialog";
import type { BoardContents, Coord } from "gomado";
import { useCallback, useMemo, useReducer, useState } from "react";

const EMPTY = 0;
const BLACK = 1;
const WHITE = -1;

type Player = typeof BLACK | typeof WHITE;

interface State
{
	gameTree: GameTree;
	currents: Record<number, number>;
	currentNodeId: number;
}

interface BoardState
{
	board: Board;
	toMove: Player;
}

interface LoadAction
{
	type: "load";
	gameTree: GameTree;
}

interface NavigateAction
{
	type: "navigate";
	steps: number;
}

interface GoToNodeAction
{
	type: "goToNode";
	nodeId: number;
}

interface MakeMoveAction
{
	type: "makeMove";
	coord: Coord | undefined;
	boardStateCache: Map<number, BoardState>;
}

interface TogglePlayerAction
{
	type: "togglePlayer";
	boardStateCache: Map<number, BoardState>;
}

interface DeleteCurrentNodeAction
{
	type: "deleteCurrentNode";
	boardStateCache: Map<number, BoardState>;
}

interface ShiftAction
{
	type: "shift";
	direction: "main" | "left" | "right";
}

type Action =
	| LoadAction
	| NavigateAction
	| GoToNodeAction
	| MakeMoveAction
	| TogglePlayerAction
	| DeleteCurrentNodeAction
	| ShiftAction;

export function useGameTree()
{
	const [state, dispatch] = useReducer(reducer, undefined, () =>
	{
		return load(new GameTree({ merger }));
	});

	const [boardStateCache] = useState(() => new Map<number, BoardState>());

	const currentBoardContents = useMemo(() =>
	{
		const node = state.gameTree.get(state.currentNodeId)!;
		const board = getBoardState(state.gameTree, state.currentNodeId, boardStateCache).board;
		const contents: BoardContents = {
			width: board.width,
			height: board.height,
			stones: [],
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

		if (node.data.B?.[0])
			contents.lastMove = parseVertex(node.data.B[0]);
		else if (node.data.W?.[0])
			contents.lastMove = parseVertex(node.data.W[0]);

		if ("TE" in node.data)
			contents.lastMoveType = "brilliant";
		else if ("IT" in node.data)
			contents.lastMoveType = "excellent";
		else if ("OK" in node.data)
			contents.lastMoveType = "good";
		else if ("DO" in node.data)
			contents.lastMoveType = "mistake";
		else if ("BM" in node.data)
			contents.lastMoveType = "blunder";

		const nextNode = state.gameTree.navigate(state.currentNodeId, 1, state.currents);
		if (nextNode !== null)
		{
			if (nextNode.data.B?.[0])
				contents.nextMove = [parseVertex(nextNode.data.B[0]), "black"];
			else if (nextNode.data.W?.[0])
				contents.nextMove = [parseVertex(nextNode.data.W[0]), "white"];
		}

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
	}, [state, boardStateCache]);

	const getCurrentBoardContents = useCallback((cursor: Coord | undefined) =>
	{
		let contents = currentBoardContents;
		const boardState = getBoardState(state.gameTree, state.currentNodeId, boardStateCache);
		if (cursor && boardState.board.get(cursor) === EMPTY)
			contents = { ...contents, cursor: [cursor, boardState.toMove === WHITE ? "white" : "black"] };

		return contents;
	}, [state, boardStateCache, currentBoardContents]);

	const loadSgf = useCallback((sgf: string) =>
	{
		const getId = (id => () => id++)(0);
		const roots = parse(sgf, { getId });
		if (roots.length === 0)
			throw new Error("This SGF does not contain any games.");

		boardStateCache.clear();
		dispatch({ type: "load", gameTree: new GameTree({ root: roots[0], getId, merger }) });
	}, [boardStateCache]);
	const goToNode = useCallback((nodeId: number) => dispatch({ type: "goToNode", nodeId }), []);
	const makeMove = useCallback(
		(coord: Coord | undefined) => dispatch({ type: "makeMove", coord, boardStateCache }),
		[boardStateCache],
	);

	const goToStart = useCallback(() => dispatch({ type: "goToNode", nodeId: state.gameTree.root.id }), [
		state.gameTree.root.id,
	]);
	const goToPreviousMove = useCallback(() => dispatch({ type: "navigate", steps: -1 }), []);
	const goToNextMove = useCallback(() => dispatch({ type: "navigate", steps: 1 }), []);
	const goToEnd = useCallback(() => dispatch({ type: "navigate", steps: Infinity }), []);

	const [previousBranchNodeId, nextBranchNodeId] = useMemo(() =>
	{
		const section = [...state.gameTree.getSection(state.gameTree.getLevel(state.currentNodeId)!)];
		const index = section.findIndex(node => node.id === state.currentNodeId);
		const previousBranchNodeId = index > 0 ? section[index - 1].id : undefined;
		const nextBranchNodeId = index < section.length - 1 ? section[index + 1].id : undefined;
		return [previousBranchNodeId, nextBranchNodeId];
	}, [state.gameTree, state.currentNodeId]);
	const goToPreviousBranch = useCallback(() =>
	{
		if (previousBranchNodeId !== undefined)
			dispatch({ type: "goToNode", nodeId: previousBranchNodeId });
	}, [previousBranchNodeId]);
	const goToNextBranch = useCallback(() =>
	{
		if (nextBranchNodeId !== undefined)
			dispatch({ type: "goToNode", nodeId: nextBranchNodeId });
	}, [nextBranchNodeId]);

	const togglePlayer = useCallback(() => dispatch({ type: "togglePlayer", boardStateCache }), [boardStateCache]);
	const deleteMove = useCallback(() =>
	{
		(async () =>
		{
			if (
				state.currentNodeId !== state.gameTree.root.id
				&& (state.gameTree.get(state.currentNodeId)!.children.length === 0
					|| await confirm("Are you sure you want to delete this branch?", { kind: "warning" }))
			)
			{
				dispatch({ type: "deleteCurrentNode", boardStateCache });
			}
		})();
	}, [state, boardStateCache]);

	const shiftToMain = useCallback(() => dispatch({ type: "shift", direction: "main" }), []);
	const shiftLeft = useCallback(() => dispatch({ type: "shift", direction: "left" }), []);
	const shiftRight = useCallback(() => dispatch({ type: "shift", direction: "right" }), []);

	const canGoBack = state.gameTree.navigate(state.currentNodeId, -1, state.currents) !== null;
	const canGoForward = state.gameTree.navigate(state.currentNodeId, 1, state.currents) !== null;
	const canGoLeft = previousBranchNodeId !== undefined;
	const canGoRight = nextBranchNodeId !== undefined;
	const canShiftToMain = useMemo(() => !state.gameTree.onMainLine(state.currentNodeId), [
		state.gameTree,
		state.currentNodeId,
	]);
	const [canShiftLeft, canShiftRight] = useMemo(() =>
	{
		let canShiftLeft = false;
		let canShiftRight = false;
		for (const node of state.gameTree.listNodesVertically(state.currentNodeId, -1, state.currents))
		{
			if (node.parentId === null)
				break;

			const siblings = state.gameTree.get(node.parentId)!.children;
			if (siblings.length > 1)
			{
				canShiftLeft = siblings[0] !== node;
				canShiftRight = siblings[siblings.length - 1] !== node;
				break;
			}
		}
		return [canShiftLeft, canShiftRight];
	}, [state.gameTree, state.currents, state.currentNodeId]);

	return {
		gameTree: state.gameTree,
		currents: state.currents,
		currentNodeId: state.currentNodeId,
		getCurrentBoardContents,
		loadSgf,
		goToNode,
		makeMove,
		goToStart: canGoBack ? goToStart : undefined,
		goToPreviousMove: canGoBack ? goToPreviousMove : undefined,
		goToNextMove: canGoForward ? goToNextMove : undefined,
		goToEnd: canGoForward ? goToEnd : undefined,
		goToPreviousBranch: canGoLeft ? goToPreviousBranch : undefined,
		goToNextBranch: canGoRight ? goToNextBranch : undefined,
		togglePlayer,
		deleteMove: canGoBack ? deleteMove : undefined,
		shiftToMain: canShiftToMain ? shiftToMain : undefined,
		shiftLeft: canShiftLeft ? shiftLeft : undefined,
		shiftRight: canShiftRight ? shiftRight : undefined,
	};
}

function getBoardState(gameTree: GameTree, nodeId: number, boardStateCache: Map<number, BoardState>): BoardState
{
	if (!boardStateCache.has(nodeId))
	{
		const node = gameTree.get(nodeId)!;
		if (node.parentId === null)
		{
			const board = Board.fromDimensions(...sgfToDimensions(node.data.SZ?.[0]));
			const toMove = doSetup(board, node) ?? BLACK;
			boardStateCache.set(node.id, { board, toMove });
		}
		else
		{
			const parentBoardState = getBoardState(gameTree, node.parentId, boardStateCache);
			let board = parentBoardState.board.clone();
			let toMove = doSetup(board, node);

			if (node.data.B?.[0] !== undefined)
			{
				if (node.data.B[0])
				{
					const vertex = parseVertex(node.data.B[0]);
					board = board.makeMove(BLACK, vertex);
				}
				toMove ??= WHITE;
			}
			else if (node.data.W?.[0] !== undefined)
			{
				if (node.data.W[0])
				{
					const vertex = parseVertex(node.data.W[0]);
					board = board.makeMove(WHITE, vertex);
				}
				toMove ??= BLACK;
			}

			toMove ??= parentBoardState.toMove;
			boardStateCache.set(node.id, { board, toMove });
		}
	}

	return boardStateCache.get(nodeId)!;
}

function deleteBoardState(node: NodeObject, boardStateCache: Map<number, BoardState>)
{
	for (const child of node.children)
		deleteBoardState(child, boardStateCache);

	boardStateCache.delete(node.id);
}

function merger(node: NodeObject, data: NodeObject["data"]): NodeObject["data"] | null
{
	if (
		data.B?.[0] !== undefined && node.data.B?.[0] === data.B?.[0]
		|| data.W?.[0] !== undefined && node.data.W?.[0] === data.W?.[0]
	)
	{
		return { ...node.data, ...data };
	}
	else
	{
		return null;
	}
}

function reducer(state: State, action: Action): State
{
	switch (action.type)
	{
		case "load":
			return load(action.gameTree);
		case "navigate":
			return navigate(state, action.steps);
		case "goToNode":
			return goToNode(state, action.nodeId);
		case "makeMove":
			return makeMove(state, action.coord, action.boardStateCache);
		case "togglePlayer":
			return togglePlayer(state, action.boardStateCache);
		case "deleteCurrentNode":
			return deleteCurrentNode(state, action.boardStateCache);
		case "shift":
			return shift(state, action.direction);
	}
}

function load(gameTree: GameTree): State
{
	return {
		gameTree,
		currents: {},
		currentNodeId: gameTree.root.id,
	};
}

function navigate(state: State, steps: number): State
{
	let nodeId = state.currentNodeId;
	while (Math.abs(steps) >= 1)
	{
		const nextNode = state.gameTree.navigate(nodeId, Math.sign(steps), state.currents);
		if (nextNode === null)
			break;
		steps -= Math.sign(steps);
		nodeId = nextNode.id;
	}
	return { ...state, currentNodeId: nodeId };
}

function goToNode(state: State, nodeId: number): State
{
	return setCurrents({ ...state, currentNodeId: nodeId });
}

function makeMove(state: State, coord: Coord | undefined, boardStateCache: Map<number, BoardState>): State
{
	const boardState = getBoardState(state.gameTree, state.currentNodeId, boardStateCache);
	if (coord !== undefined && boardState.board.get(coord) !== EMPTY)
		return state;

	const newNodeId: { value: number | null } = { value: null }; // TypeScript CFA goes wrong if this isn't an object.
	const newGameTree = state.gameTree.mutate(draft =>
	{
		newNodeId.value = draft.appendNode(state.currentNodeId, {
			[boardState.toMove === WHITE ? "W" : "B"]: [coord !== undefined ? stringifyVertex(coord) : ""],
		});
	});

	if (newNodeId.value === null)
		return state;

	const newCurrents = { ...state.currents };
	newCurrents[state.currentNodeId] = newNodeId.value;

	return {
		gameTree: newGameTree,
		currents: newCurrents,
		currentNodeId: newNodeId.value,
	};
}

function togglePlayer(state: State, boardStateCache: Map<number, BoardState>): State
{
	const node = state.gameTree.get(state.currentNodeId)!;
	const oldValue = getBoardState(state.gameTree, state.currentNodeId, boardStateCache).toMove;
	deleteBoardState(node, boardStateCache);

	if (node.data.PL?.[0])
	{
		const newGameTree = state.gameTree.mutate(draft => draft.removeProperty(state.currentNodeId, "PL"));
		const newBoardState = getBoardState(newGameTree, state.currentNodeId, boardStateCache);
		deleteBoardState(node, boardStateCache);
		if (newBoardState.toMove !== oldValue)
			return { ...state, gameTree: newGameTree };
	}

	const newGameTree = state.gameTree.mutate(draft =>
		draft.updateProperty(state.currentNodeId, "PL", [oldValue === WHITE ? "B" : "W"])
	);
	return { ...state, gameTree: newGameTree };
}

function deleteCurrentNode(state: State, boardStateCache: Map<number, BoardState>): State
{
	if (state.currentNodeId === state.gameTree.root.id)
		return state;

	const node = state.gameTree.get(state.currentNodeId)!;
	const parentNodeId = state.gameTree.navigate(state.currentNodeId, -1, state.currents)!.id;
	const newCurrents = { ...state.currents };
	delete newCurrents[parentNodeId];
	deleteCurrents(node, newCurrents);
	deleteBoardState(node, boardStateCache);
	return {
		gameTree: state.gameTree.mutate(draft => draft.removeNode(state.currentNodeId)),
		currents: newCurrents,
		currentNodeId: parentNodeId,
	};
}

function shift(state: State, direction: "main" | "left" | "right"): State
{
	let gameTree = state.gameTree;
	for (const node of state.gameTree.listNodesVertically(state.currentNodeId, -1, state.currents))
	{
		if (node.parentId === null || gameTree.get(node.parentId)!.children.length === 1)
			continue;

		gameTree = gameTree.mutate(draft => draft.shiftNode(node.id, direction));

		if (direction !== "main")
			break;
	}

	return setCurrents({ ...state, gameTree });
}

function setCurrents(state: State): State
{
	const newCurrents = { ...state.currents };
	for (const node of state.gameTree.listNodesVertically(state.currentNodeId, -1, newCurrents))
	{
		if (node.parentId !== null)
			newCurrents[node.parentId] = node.id;
	}
	return { ...state, currents: newCurrents };
}

function deleteCurrents(node: NodeObject, currents: Record<number, number>)
{
	for (const child of node.children)
		deleteCurrents(child, currents);

	delete currents[node.id];
}

function sgfToDimensions(sz: string | undefined): [number, number]
{
	if (!sz)
		return [19, 19];

	const [width, height] = sz.split(":").map(Number);
	return [width, height ?? width];
}

function doSetup(board: Board, node: NodeObject): Player | undefined
{
	for (const vertex of node.data.AE?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, EMPTY);
	for (const vertex of node.data.AB?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, BLACK);
	for (const vertex of node.data.AW?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, WHITE);

	if (node.data.PL?.[0])
		return node.data.PL[0] === "W" ? WHITE : BLACK;
	else if (node.data.HA !== undefined)
		return WHITE;
	else
		return undefined;
}
