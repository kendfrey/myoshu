import { drawBoard, enableAutoRender } from "gomado";
import { useEffect, useRef } from "react";
import "./App.css";

function App()
{
	const canvasRef = useRef<HTMLCanvasElement>(null);

	useEffect(() =>
	{
		if (canvasRef.current)
		{
			drawBoard(
				canvasRef.current,
				{ width: 19, height: 19, stones: [[[16, 3], "black"]] },
			);
			return enableAutoRender(canvasRef.current);
		}
	}, []);

	return (
		<main
			style={{ display: "flex", alignItems: "stretch", height: "100vh" }}
		>
			<canvas ref={canvasRef} style={{ flex: "0 1 100vh", minWidth: 0 }}></canvas>
			<div style={{ flex: "1 0 10rem" }}>
				Hello, World!
			</div>
		</main>
	);
}

export default App;
