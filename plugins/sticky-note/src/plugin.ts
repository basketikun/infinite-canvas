import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { nodes } from "@infinite-canvas/plugin-sdk/builtin";
import { note } from "./nodes/note";

export default definePlugin({
    contributions: [
        contribute(nodes, { id: note.type, value: note }),
    ],
});
