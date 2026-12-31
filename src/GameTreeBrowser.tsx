import "./GameTreeBrowser.css";
import { NodeObject } from "@sabaki/immutable-gametree";
import { useEffect, useMemo } from "react";

export default function GameTreeBrowser(
	{ gameTree, currents, currentNodeId, setCurrentNodeId }: {
		gameTree: GameTree;
		currents: Record<number, number>;
		currentNodeId: number;
		setCurrentNodeId: (node: number) => void;
	},
)
{
	const [renderedDimmedLines, renderedDimmedNodes, renderedLines, renderedNodes, width, height] = useMemo(() =>
	{
		const renderedDimmedLines: React.ReactNode[] = [];
		const renderedDimmedNodes: React.ReactNode[] = [];
		const renderedLines: React.ReactNode[] = [];
		const renderedNodes: React.ReactNode[] = [];
		const levelIndent: number[] = [];
		const nodeIndent = new Map<number, number>();
		let maxWidth = 1;
		render(gameTree.root, 0, 0, true);
		return [renderedDimmedLines, renderedDimmedNodes, renderedLines, renderedNodes, maxWidth, levelIndent.length];

		function render(node: NodeObject, level: number, minIndent: number, currentLine: boolean)
		{
			minIndent = Math.max(minIndent, levelIndent[level] ?? 0, levelIndent[level + 1] ?? 0);
			const nextNode = gameTree.navigate(node.id, 1, currents);

			for (const child of node.children)
				render(child, level + 1, minIndent, currentLine && child === nextNode);

			const indent = node.children.length > 0 ? nodeIndent.get(node.children[0].id)! : minIndent;
			levelIndent[level] = indent + 1;
			nodeIndent.set(node.id, indent);
			maxWidth = Math.max(maxWidth, indent + 1);

			let className = "node";

			if (node.id === currentNodeId)
				className += " current";

			if ("TE" in node.data)
				className += " te";
			else if ("IT" in node.data)
				className += " it";
			else if ("OK" in node.data)
				className += " ok";
			else if ("DO" in node.data)
				className += " do";
			else if ("BM" in node.data)
				className += " bm";

			if ("HO" in node.data)
				className += " ho";

			(currentLine ? renderedNodes : renderedDimmedNodes).push(
				<div
					key={node.id}
					className={className}
					style={{ gridRow: level + 1, gridColumn: indent + 1 }}
					onClick={() => setCurrentNodeId(node.id)}
				>
					<div></div>
				</div>,
			);

			for (const child of node.children)
			{
				(currentLine && child === nextNode ? renderedLines : renderedDimmedLines).push(
					<div
						key={`line${child.id}`}
						className="line"
						style={{
							gridRow: `${level + 1} / span 2`,
							gridColumn: `${indent + 1} / ${nodeIndent.get(child.id)! + 2}`,
						}}
					></div>,
				);
			}
		}
	}, [gameTree, currents, currentNodeId, setCurrentNodeId]);

	useEffect(() =>
	{
		document.querySelector(`.node.current`)?.scrollIntoView({ block: "center", inline: "nearest" });
	}, [currentNodeId]);

	return (
		<div
			className="game-tree-browser"
			style={{ gridTemplateRows: `repeat(${height}, 1rem)`, gridTemplateColumns: `repeat(${width}, 1rem)` }}
		>
			<div className="dimmed">
				{renderedDimmedLines}
				{renderedDimmedNodes}
			</div>
			{renderedLines}
			{renderedNodes}
		</div>
	);
}
