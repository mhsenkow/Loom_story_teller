// Names shared Loom modules use while drawing. This Worker program does not
// include the DOM lib (it clashes with the Workers Request type), and these
// declarations exist only so imported chart modules typecheck here.

type CanvasTextAlign = "start" | "end" | "left" | "right" | "center";
type CanvasTextBaseline = "top" | "hanging" | "middle" | "alphabetic" | "ideographic" | "bottom";
type CanvasLineCap = "butt" | "round" | "square";
type CanvasLineJoin = "miter" | "round" | "bevel";

interface CanvasRenderingContext2D {
  [prop: string]: any;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  save(): void;
  restore(): void;
  measureText(text: string): { width: number };
}

interface Document {
  documentElement: { getAttribute(name: string): string | null };
  createElement(tag: string): any;
  fonts: { load(spec: string): Promise<unknown> };
  head: { appendChild(node: unknown): void };
}

declare const document: Document;
declare const window: {
  matchMedia(query: string): { matches: boolean };
};
