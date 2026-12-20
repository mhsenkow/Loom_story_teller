import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLoomStore } from "@/lib/store";
import { PromptDialog } from "../PromptDialog";
import { DetailPanel } from "../DetailPanel";
import { FilesView } from "../sidebar/FilesView";
import { StartHere } from "../StartHere";
import { GlobalFileDropOverlay } from "../GlobalFileDropOverlay";
import { LOOM_INGEST_FILES_EVENT } from "@/lib/loomDatasetEvents";

beforeEach(() => {
  useLoomStore.setState({
    promptDialog: null,
    selectedFile: null,
    panelOpen: true,
    panelTab: "chart",
    sidebarOpen: false,
    dataRegionOpen: false,
    dataSourcesExpanded: false,
    reconnectingLabel: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Wave 3A UI ergonomics", () => {
  it("PromptDialog supports confirm-only mode and secondaryField above CommunityThread", async () => {
    const onConfirm = vi.fn();
    useLoomStore.setState({
      promptDialog: {
        title: "Add KPI",
        defaultValue: "42",
        secondaryField: { label: "Label (optional)", defaultValue: "" },
        confirmLabel: "Save KPI",
        onConfirm,
      },
    });
    const { container } = render(<PromptDialog />);
    const overlay = container.querySelector('[role="dialog"]')?.closest('[style*="z-index"]');
    expect(overlay?.getAttribute("style")).toContain("240");
    fireEvent.change(screen.getByLabelText("Label (optional)"), { target: { value: "Users" } });
    fireEvent.click(screen.getByRole("button", { name: "Save KPI" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("42", "Users"));

    const confirmFn = vi.fn();
    useLoomStore.setState({
      promptDialog: {
        title: "Delete comment?",
        message: "This can’t be undone.",
        confirmLabel: "Delete",
        onConfirm: confirmFn,
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    await waitFor(() => expect(confirmFn).toHaveBeenCalledWith(""));
  });

  it("DetailPanel EmptyDatasetState opens Data library expanded", () => {
    render(<DetailPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Open Data library" }));
    const st = useLoomStore.getState();
    expect(st.dataRegionOpen).toBe(true);
    expect(st.dataSourcesExpanded).toBe(true);
    expect(st.sidebarOpen).toBe(true);
  });

  it("FilesView renders linked-folder reconnect and scan cancel controls", () => {
    const onReconnect = vi.fn();
    const onCancel = vi.fn();
    render(
      <FilesView
        mountedFolder="web://vault"
        folderName="My folder"
        files={[]}
        isScanning
        selectedFile={null}
        onPickFolder={vi.fn()}
        onSelectFile={vi.fn()}
        onOpenDataRegion={vi.fn()}
        formatNumber={(n) => String(n)}
        isWeb
        linkedAccessBlocked
        onReconnectLinkedFolder={onReconnect}
        onCancelFolderScan={onCancel}
        folderScan={{ dirsScanned: 2, filesFound: 12, unsupported: 0, capped: false }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reconnect linked folder" }));
    expect(onReconnect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("12 files");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("StartHere shows reconnecting state and dispatches cancel on Start fresh", () => {
    const cancelSpy = vi.fn();
    window.addEventListener("loom:cancel-reconnect", cancelSpy);
    useLoomStore.setState({ reconnectingLabel: "USGS Earthquakes" });
    render(<StartHere />);
    expect(screen.getByText(/Reconnecting to USGS Earthquakes/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start fresh" }));
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(useLoomStore.getState().reconnectingLabel).toBeNull();
    window.removeEventListener("loom:cancel-reconnect", cancelSpy);
  });

  it("GlobalFileDropOverlay ignores non-file drags and dispatches dropped files", () => {
    const ingestSpy = vi.fn();
    window.addEventListener(LOOM_INGEST_FILES_EVENT, ingestSpy);
    render(<GlobalFileDropOverlay />);

    fireEvent.dragEnter(window, { dataTransfer: { types: ["text/plain"] } });
    expect(screen.queryByTestId("global-file-drop-overlay")).toBeNull();

    const file = new File(["a,b\n1,2\n"], "test.csv", { type: "text/csv" });
    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
    expect(screen.getByTestId("global-file-drop-overlay")).toBeInTheDocument();
    fireEvent.drop(window, { dataTransfer: { types: ["Files"], files: [file] } });
    expect(screen.queryByTestId("global-file-drop-overlay")).toBeNull();
    expect(ingestSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener(LOOM_INGEST_FILES_EVENT, ingestSpy);
  });
});
