import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { nodes, nodeResources } from "@infinite-canvas/plugin-sdk/builtin";
import { workflow } from "./nodes/workflow";
import { workflowOutputResource } from "./output";
import { setup } from "./setup";

export default definePlugin({
    setup,
    contributions: [
        contribute(nodes, { id: workflow.type, value: workflow }),
        contribute(nodeResources, { id: "comfyui:workflow-output", value: workflowOutputResource }),
    ],
});
