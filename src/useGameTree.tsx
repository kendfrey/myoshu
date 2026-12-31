import Board from "@sabaki/go-board";
import GameTree, { type NodeObject } from "@sabaki/immutable-gametree";
import { parse, parseCompressedVertices, parseVertex, stringify, stringifyVertex } from "@sabaki/sgf";
import { getVersion } from "@tauri-apps/api/app";
import { confirm, message, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { BoardContents, Coord } from "gomado";
import { useCallback, useMemo, useState } from "react";

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = -1;

export type Player = typeof BLACK | typeof WHITE;

const AP = `Myoshu:${await getVersion()}`;

const DIALOG_FILTERS = [{ name: "SGF Files", extensions: ["sgf"] }, { name: "All Files", extensions: ["*"] }];

interface State
{
	gameTree: GameTree;
	file: string | undefined;
	lastSavedHash: string;
	currents: Record<number, number>;
	currentNodeId: number;
}

interface BoardState
{
	board: Board;
	moveNumber: number;
	toMove: Player;
}

export function useGameTree()
{
	const [state, setState] = useState(() =>
	{
		return init(newGameTree(), undefined);
	});

	const [boardStateCache] = useState(() => new Map<number, BoardState>());

	const currentBoardState = getBoardState(state.gameTree, state.currentNodeId, boardStateCache);

	const currentBoardContents = useMemo(() =>
	{
		const node = state.gameTree.get(state.currentNodeId)!;
		const board = currentBoardState.board;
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
	}, [state, currentBoardState]);

	const getCurrentBoardContents = useCallback((cursor: Coord | undefined) =>
	{
		let contents = currentBoardContents;
		if (cursor && currentBoardState.board.get(cursor) === EMPTY)
			contents = { ...contents, cursor: [cursor, currentBoardState.toMove === WHITE ? "white" : "black"] };

		return contents;
	}, [currentBoardState, currentBoardContents]);

	const shouldDiscardChanges = useCallback(
		async () =>
			state.gameTree.getHash() === state.lastSavedHash
			|| await confirm("Do you want to discard unsaved changes?", { kind: "warning" }),
		[state.gameTree, state.lastSavedHash],
	);
	const load = useCallback(async (gameTree: GameTree, file: string | undefined, discard?: boolean) =>
	{
		if (discard || await shouldDiscardChanges())
		{
			boardStateCache.clear();
			setState(init(gameTree, file));
		}
	}, [shouldDiscardChanges, boardStateCache]);
	const newGame = useCallback(() => load(newGameTree(), undefined), [load]);
	const loadSgf = useCallback((sgf: string, file: string | undefined, discard?: boolean) =>
	{
		try
		{
			const getId = (id => () => id++)(0);
			const roots = parse(sgf, { getId });
			if (roots.length === 0)
				throw new Error("This SGF does not contain any games.");

			const gameTree = new GameTree({ root: roots[0], getId, merger });
			// Workaround for https://github.com/SabakiHQ/sgf/issues/47
			for (const node of gameTree.listNodes())
			{
				if (typeof node.id !== "number")
					throw new Error("Parsed game tree is invalid.");
			}
			load(gameTree, file, discard);
		}
		catch (e)
		{
			message("Could not load SGF.\n" + String(e), { kind: "error" });
		}
	}, [load]);
	const loadFile = useCallback(
		async (file: string, discard?: boolean) =>
		{
			try
			{
				loadSgf(await readTextFile(file), file, discard);
			}
			catch (e)
			{
				message("Could not load file.\n" + String(e), { kind: "error" });
			}
		},
		[loadSgf],
	);
	const openFile = useCallback(async () =>
	{
		if (!await shouldDiscardChanges())
			return;

		const file = await open({ filters: DIALOG_FILTERS });

		if (!file)
			return;

		loadFile(file, true);
	}, [shouldDiscardChanges, loadFile]);

	const getSgf = useCallback(() => stringify([state.gameTree.root], { linebreak: "", indent: "" }), [state.gameTree]);
	const saveFile = useCallback(async (saveAs: boolean = false) =>
	{
		const file = saveAs || !state.file
			? await save({ filters: DIALOG_FILTERS, defaultPath: state.file })
			: state.file;

		if (!file)
			return;

		try
		{
			await writeTextFile(file, getSgf());
			const savedHash = state.gameTree.getHash();
			setState(s => ({ ...s, file, lastSavedHash: savedHash }));
		}
		catch (e)
		{
			message("Could not save file.\n" + String(e), { kind: "error" });
		}
	}, [state.gameTree, state.file, getSgf]);

	const goToNode = useCallback((nodeId: number) => setState(s => goToNodeImpl(s, nodeId)), []);
	const makeMove = useCallback(
		(coord: Coord | undefined) => setState(s => makeMoveImpl(s, coord, boardStateCache)),
		[boardStateCache],
	);

	const goToStart = useCallback(() => setState(s => goToNodeImpl(s, state.gameTree.root.id)), [
		state.gameTree.root.id,
	]);
	const goToPreviousMove = useCallback(() => setState(s => navigate(s, -1)), []);
	const goToNextMove = useCallback(() => setState(s => navigate(s, 1)), []);
	const goToEnd = useCallback(() => setState(s => navigate(s, Infinity)), []);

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
			setState(s => goToNodeImpl(s, previousBranchNodeId));
	}, [previousBranchNodeId]);
	const goToNextBranch = useCallback(() =>
	{
		if (nextBranchNodeId !== undefined)
			setState(s => goToNodeImpl(s, nextBranchNodeId));
	}, [nextBranchNodeId]);

	const togglePlayer = useCallback(() => setState(s => togglePlayerImpl(s, boardStateCache)), [boardStateCache]);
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
				setState(s => deleteCurrentNode(s, boardStateCache));
			}
		})();
	}, [state, boardStateCache]);

	const shiftToMain = useCallback(() => setState(s => shift(s, "main")), []);
	const shiftLeft = useCallback(() => setState(s => shift(s, "left")), []);
	const shiftRight = useCallback(() => setState(s => shift(s, "right")), []);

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
		file: state.file,
		currents: state.currents,
		currentNodeId: state.currentNodeId,
		blackCaptures: currentBoardState.board.getCaptures(BLACK),
		whiteCaptures: currentBoardState.board.getCaptures(WHITE),
		moveNumber: currentBoardState.moveNumber,
		toMove: currentBoardState.toMove,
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
			doSetup(board, node);
			const moveNumber = getMoveNumber(node) ?? 0;
			const toMove = getToMove(node) ?? BLACK;
			boardStateCache.set(node.id, { board, moveNumber, toMove });
		}
		else
		{
			const parentBoardState = getBoardState(gameTree, node.parentId, boardStateCache);
			let board = parentBoardState.board.clone();
			doSetup(board, node);
			let moveNumber = parentBoardState.moveNumber;
			let toMove = parentBoardState.toMove;

			if (node.data.B?.[0] !== undefined)
			{
				if (node.data.B[0])
				{
					const vertex = parseVertex(node.data.B[0]);
					board = board.makeMove(BLACK, vertex);
				}
				moveNumber++;
				toMove = WHITE;
			}
			else if (node.data.W?.[0] !== undefined)
			{
				if (node.data.W[0])
				{
					const vertex = parseVertex(node.data.W[0]);
					board = board.makeMove(WHITE, vertex);
				}
				moveNumber++;
				toMove = BLACK;
			}

			moveNumber = getMoveNumber(node) ?? moveNumber;
			toMove = getToMove(node) ?? toMove;
			boardStateCache.set(node.id, { board, moveNumber, toMove });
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

function newGameTree(): GameTree
{
	return new GameTree({
		merger,
		root: {
			id: 0,
			data: {
				GM: ["1"],
				FF: ["4"],
				CA: ["UTF-8"],
				AP: [AP],
			},
			parentId: null,
			children: [],
		},
	});
}

function init(gameTree: GameTree, file: string | undefined): State
{
	return {
		gameTree,
		file,
		lastSavedHash: gameTree.getHash(),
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

function goToNodeImpl(state: State, nodeId: number): State
{
	return setCurrents({ ...state, currentNodeId: nodeId });
}

function makeMoveImpl(state: State, coord: Coord | undefined, boardStateCache: Map<number, BoardState>): State
{
	const boardState = getBoardState(state.gameTree, state.currentNodeId, boardStateCache);
	if (coord !== undefined && boardState.board.get(coord) !== EMPTY)
		return state;

	const newNodeId: { value: number | null } = { value: null }; // TypeScript CFA goes wrong if this isn't an object.
	const newState = edit(state, draft =>
	{
		newNodeId.value = draft.appendNode(state.currentNodeId, {
			[boardState.toMove === WHITE ? "W" : "B"]: [coord !== undefined ? stringifyVertex(coord) : ""],
		});
	});

	if (newNodeId.value === null)
		return state;

	newState.currents[state.currentNodeId] = newNodeId.value;
	newState.currentNodeId = newNodeId.value;
	return newState;
}

function togglePlayerImpl(state: State, boardStateCache: Map<number, BoardState>): State
{
	const node = state.gameTree.get(state.currentNodeId)!;
	const oldValue = getBoardState(state.gameTree, state.currentNodeId, boardStateCache).toMove;
	deleteBoardState(node, boardStateCache);

	if (node.data.PL?.[0])
	{
		const newState = edit(state, draft => draft.removeProperty(state.currentNodeId, "PL"));
		const newBoardState = getBoardState(newState.gameTree, newState.currentNodeId, boardStateCache);
		deleteBoardState(node, boardStateCache);
		if (newBoardState.toMove !== oldValue)
			return newState;
	}

	return edit(state, draft => draft.updateProperty(state.currentNodeId, "PL", [oldValue === WHITE ? "B" : "W"]));
}

function deleteCurrentNode(state: State, boardStateCache: Map<number, BoardState>): State
{
	if (state.currentNodeId === state.gameTree.root.id)
		return state;

	const node = state.gameTree.get(state.currentNodeId)!;
	const parentNodeId = state.gameTree.navigate(state.currentNodeId, -1, state.currents)!.id;
	const newState = edit(state, draft => draft.removeNode(state.currentNodeId));
	delete newState.currents[parentNodeId];
	deleteCurrents(node, newState.currents);
	deleteBoardState(node, boardStateCache);
	newState.currentNodeId = parentNodeId;
	return newState;
}

function shift(state: State, direction: "main" | "left" | "right"): State
{
	return setCurrents(edit(state, draft =>
	{
		for (const node of state.gameTree.listNodesVertically(state.currentNodeId, -1, state.currents))
		{
			if (node.parentId === null || state.gameTree.get(node.parentId)!.children.length === 1)
				continue;

			draft.shiftNode(node.id, direction);

			if (direction !== "main")
				break;
		}
	}));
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

function doSetup(board: Board, node: NodeObject)
{
	for (const vertex of node.data.AE?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, EMPTY);
	for (const vertex of node.data.AB?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, BLACK);
	for (const vertex of node.data.AW?.flatMap(parseCompressedVertices) ?? [])
		board.set(vertex, WHITE);
}

function getMoveNumber(node: NodeObject): number | undefined
{
	return node.data.MN?.[0] !== undefined ? Number(node.data.MN[0]) : undefined;
}

function getToMove(node: NodeObject): Player | undefined
{
	if (node.data.PL?.[0])
		return node.data.PL[0] === "W" ? WHITE : BLACK;
	else if (node.data.HA !== undefined)
		return WHITE;
	else
		return undefined;
}

function edit(state: State, mutator: (draft: GameTree.Draft) => void): State
{
	return {
		gameTree: state.gameTree.mutate(draft =>
		{
			if (draft.root.data.AP?.[0] !== AP)
				draft.updateProperty(draft.root.id, "AP", [AP]);
			mutator(draft);
		}),
		file: state.file,
		lastSavedHash: state.lastSavedHash,
		currents: { ...state.currents },
		currentNodeId: state.currentNodeId,
	};
}
