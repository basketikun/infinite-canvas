import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { nodes } from "@infinite-canvas/plugin-sdk/builtin";
import { workflow } from "./nodes/workflow";

export default definePlugin({
    contributions: [
        contribute(nodes, { id: workflow.type, value: workflow }),
    ],
});
