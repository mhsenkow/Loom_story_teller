// Names shared Loom modules use while drawing. This Worker program does not
// include the DOM lib (it clashes with the Workers Request type), and these
// declarations exist only so imported chart modules typecheck here.

type CanvasTextAlign = "start" | "end" | "left" | "right" | "center";
type CanvasTextBaseline = "top" | "hanging" | "middle" | "alphabetic" | "ideographic" | "bottom";
type CanvasLineCap = "butt" | "round" | "square";
type CanvasLineJoin = "miter" | "round" | "bevel";

interface CanvasRenderingContext2D {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createElement(tag: string): any;
  fonts: { load(spec: string): Promise<unknown> };
  head: { appendChild(node: unknown): void };
}

declare const document: Document;
declare const window: {
  matchMedia(query: string): { matches: boolean };
};
