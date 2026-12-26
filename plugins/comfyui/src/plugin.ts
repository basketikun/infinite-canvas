import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { nodes } from "@infinite-canvas/plugin-sdk/builtin";
import { workflow } from "./nodes/workflow";
import { setup } from "./setup";

export default definePlugin({
    setup,
    contributions: [
        contribute(nodes, { id: workflow.type, value: workflow }),
    ],
});
