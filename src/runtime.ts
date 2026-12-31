import { FolderPicker } from "./folderPicker.ts";
import { OutputService } from "./output.ts";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { MediaLive } from "./media.ts";
import { StorageLive } from "./projectStore.ts";
import { ArchiveService } from "./archiveService.ts";

export const runtime = ManagedRuntime.make(
  Layer.mergeAll(
    FolderPicker.Default,
    StorageLive,
    MediaLive,
    ArchiveService.Default,
    OutputService.Default,
  ),
);

if (import.meta.hot) import.meta.hot.dispose(() => runtime.dispose());
