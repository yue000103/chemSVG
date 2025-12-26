<template>
    <div class="jsme-layout">
        <div class="jsme-top">
            <div class="jsme-controls">
                <div v-if="showTags" class="tag-controls">
                    <span class="control-label">显示维度：</span>
                    <div class="tag-buttons">
                        <button
                            type="button"
                            class="tag-button"
                            :class="{ active: selectedTag === '' }"
                            @click="setSelectedTag('')"
                        >
                            无标注
                        </button>
                        <button
                            v-for="option in tagOptions"
                            :key="option.value"
                            type="button"
                            class="tag-button"
                            :class="{ active: selectedTag === option.value }"
                            @click="setSelectedTag(option.value)"
                        >
                            {{ option.label }}
                        </button>
                    </div>
                </div>

                <button
                    v-if="showTags"
                    type="button"
                    class="control-button"
                    :disabled="draftCount === 0"
                    @click="openDraftModal"
                >
                    提交修改
                    <span v-if="draftCount">({{ draftCount }})</span>
                </button>
            </div>
        </div>

        <div class="jsme-bottom">
            <div class="jsme-bottom-left">
                <div
                    ref="wrapperRef"
                    class="jsme-wrapper"
                    @mousemove="updateTooltip"
                    @mouseleave="clearHover"
                    @mousedown.capture="selectHoveredAtom($event)"
                >
                    <div ref="canvasRef" class="jsme-canvas">
                        <div ref="containerRef" class="jsme-container"></div>

                        <!-- <svg
                            v-if="overlayViewBox"
                            class="jsme-overlay"
                            :viewBox="overlayViewBox"
                            aria-hidden="true"
                        >
                            <line
                                v-for="segment in bondHighlightSegments"
                                :key="`${segment.key}-${segment.color}`"
                                class="bond-highlight-line"
                                :x1="segment.x1"
                                :y1="segment.y1"
                                :x2="segment.x2"
                                :y2="segment.y2"
                                :stroke="getTagStroke(segment.color)"
                                :stroke-width="bondHighlightStrokeWidth"
                            />
                        </svg> -->
                        <div
                            v-if="hoveredItem"
                            class="jsme-tooltip"
                            :style="tooltipStyle"
                        >
                            <div class="tooltip-title">
                                {{ hoveredItem.label }}
                            </div>
                            <div
                                v-if="hoveredItem.comments"
                                class="tooltip-line"
                            >
                                {{ hoveredItem.comments }}
                            </div>
                            <div v-if="hoveredItem.detail" class="tooltip-line">
                                标注：{{ hoveredItem.detail }}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div class="jsme-bottom-right">
                <div v-if="showTags && legendGroups.length" class="tag-legend">
                    <div class="legend-title">图例</div>
                    <div class="legend-grid">
                        <div
                            v-for="group in legendGroups"
                            :key="group.key"
                            class="legend-group"
                        >
                            <div class="legend-label">{{ group.label }}</div>
                            <div class="legend-levels">
                                <div
                                    v-for="level in group.levels"
                                    :key="level.name"
                                    class="legend-level"
                                >
                                    <span
                                        class="legend-swatch"
                                        :style="{ background: level.color }"
                                    ></span>
                                    <span class="legend-text">
                                        {{ level.name }}
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div v-if="selectedAtom || selectedBondKey" class="jsme-editor-panel">
            <div class="panel-title">Comments · {{ selectedAtomLabel }}</div>
            <input
                v-model="editComment"
                class="comment-input"
                type="text"
                :readonly="!showTags"
                @blur="saveCurrentDraft"
            />
            <div class="panel-actions">
                <button v-if="showTags" type="button" @click="openDraftModal">
                    提交修改
                </button>
                <button type="button" class="ghost" @click="clearSelectedAtom">
                    {{ showTags ? "暂存并关闭" : "关闭" }}
                </button>
            </div>
        </div>

        <div
            v-if="showTags && isDraftModalOpen"
            class="modal-backdrop"
            @click.self="closeDraftModal"
        >
            <div class="modal">
                <div class="modal-title">提交修改</div>
                <table class="modal-table">
                    <thead>
                        <tr>
                            <th scope="col">修改之前的comments</th>
                            <th scope="col">修改之后的comments</th>
                            <th scope="col" class="modal-action-col">操作</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr
                            v-for="draft in draftEdits"
                            :key="`${draft.type}-${
                                draft.bondKey ?? draft.mapNum
                            }`"
                        >
                            <td>{{ draft.originalComments }}</td>
                            <td>
                                <input
                                    v-model="draft.updatedComments"
                                    class="modal-input"
                                    type="text"
                                />
                            </td>
                            <td class="modal-action-col">
                                <button
                                    type="button"
                                    class="modal-delete"
                                    @click="removeDraft(draft)"
                                >
                                    删除
                                </button>
                            </td>
                        </tr>
                    </tbody>
                </table>
                <div class="modal-actions">
                    <button type="button" @click="submitDrafts">提交</button>
                    <button
                        type="button"
                        class="ghost"
                        @click="closeDraftModal"
                    >
                        取消
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>

<script setup>
import { computed, ref, toRef, watch } from "vue";
import { useJsmeBridgeData } from "./JsmeBridgeData";

const props = defineProps({
    moleculePath: {
        type: String,
        default: "",
    },
    showTags: {
        type: Boolean,
        default: true,
    },
    molecule: {
        type: Object,
        default: null,
    },
});

const moleculePathRef = toRef(props, "moleculePath");
const containerRef = ref(null);
const wrapperRef = ref(null);
const canvasRef = ref(null);
const tooltip = ref({ x: 0, y: 0 });
const moleculeRef = ref(null);
let loadToken = 0;

const normalizeMoleculeData = (payload) => {
    if (!payload || typeof payload !== "object") {
        return null;
    }
    return payload.data && typeof payload.data === "object"
        ? payload.data
        : payload;
};

const normalizeMoleculePath = (path) => {
    if (!path) {
        return "";
    }
    if (/^[a-zA-Z]+:\/\//.test(path)) {
        return path;
    }
    const isWindowsAbsolute = /^[a-zA-Z]:[\\/]/.test(path);
    const isUnixAbsolute = path.startsWith("/");
    if (import.meta.env.DEV && (isWindowsAbsolute || isUnixAbsolute)) {
        return `/__local_file?path=${encodeURIComponent(path)}`;
    }
    if (isWindowsAbsolute) {
        return `file:///${path.replace(/\\/g, "/")}`;
    }
    return path;
};

const loadMoleculeFromPath = async (path) => {
    if (!path) {
        moleculeRef.value = normalizeMoleculeData(props.molecule);
        console.log("1226   moleculeRef.value", moleculeRef.value);

        return;
    }

    const token = (loadToken += 1);
    try {
        const response = await fetch(normalizeMoleculePath(path));
        if (!response.ok) {
            throw new Error(
                `Failed to load molecule JSON (${response.status}).`
            );
        }
        const data = await response.json();
        if (token !== loadToken) {
            return;
        }
        moleculeRef.value = normalizeMoleculeData(data);
    } catch (error) {
        if (token !== loadToken) {
            return;
        }
        console.warn("Failed to load molecule JSON.", error);
        if (!import.meta.env.DEV) {
            console.warn(
                "Local file paths are not accessible in production builds."
            );
        }
        moleculeRef.value = normalizeMoleculeData(props.molecule);
    }
};

watch(
    () => props.moleculePath,
    (path) => {
        loadMoleculeFromPath(path);
    },
    { immediate: true }
);

watch(
    () => props.molecule,
    (value) => {
        if (!props.moleculePath) {
            moleculeRef.value = normalizeMoleculeData(value);
        }
    },
    { immediate: true }
);

const {
    hoveredAtom,
    hoveredBond,
    selectedAtom,
    selectedBondKey,
    editComment,
    draftEdits,
    draftCount,
    isDraftModalOpen,
    atomIndexBounds,
    highlightAtomIndex,
    tagOptions,
    selectedTag,
    combinedTagFlavor,
    selectedTagAtoms,
    selectedAtomLabel,
    overlayViewBox,
    bondHighlightSegments,
    bondHighlightStrokeWidth,
    getTagStroke,
    saveCurrentDraft,
    openDraftModal,
    closeDraftModal,
    submitDrafts,
    removeDraft,
    clearSelectedAtom,
    selectHoveredAtom,
    updateBondHover,
    clearHover,
} = useJsmeBridgeData({
    moleculeRef,
    containerRef,
    canvasRef,
    wrapperRef,
    moleculePath: moleculePathRef,
});

const hoveredItem = computed(() => hoveredAtom.value || hoveredBond.value);
const combinedTagKey = "nuc_elec";
const acidBaseTagKey = "acid_base";
const allTagsKey = "all";
const legendCatalog = {
    electrophilic: {
        key: "electrophilic",
        label: "亲电 (electrophilic)",
        levels: [
            { name: "low", index: 1 },
            { name: "medium", index: 2 },
            { name: "high", index: 3 },
            { name: "max", index: 4 },
        ],
    },
    nucleophilic: {
        key: "nucleophilic",
        label: "亲核 (nucleophilic)",
        levels: [
            { name: "low", index: 11 },
            { name: "medium", index: 12 },
            { name: "high", index: 13 },
            { name: "max", index: 14 },
        ],
    },
    base: {
        key: "base",
        label: "碱性 (base)",
        levels: [
            { name: "low", index: 21 },
            { name: "medium", index: 22 },
            { name: "high", index: 23 },
            { name: "max", index: 24 },
        ],
    },
    protect: {
        key: "protect",
        label: "保护基团 (protect)",
        levels: [
            { name: "low", index: 31 },
            { name: "medium", index: 32 },
            { name: "high", index: 33 },
            { name: "max", index: 34 },
        ],
    },
    acid: {
        key: "acid",
        label: "酸性 (acid)",
        levels: [
            { name: "low", index: 41 },
            { name: "medium", index: 42 },
            { name: "high", index: 43 },
            { name: "max", index: 44 },
        ],
    },
};

const legendGroups = computed(() => {
    if (!props.showTags) {
        return [];
    }
    const selected = selectedTag.value;
    if (!selected) {
        return [];
    }

    let groups = [];
    if (selected === allTagsKey) {
        groups = [
            legendCatalog.electrophilic,
            legendCatalog.nucleophilic,
            legendCatalog.base,
            legendCatalog.protect,
            legendCatalog.acid,
        ];
    } else if (selected === combinedTagKey) {
        groups = [legendCatalog.nucleophilic, legendCatalog.electrophilic];
    } else if (selected === acidBaseTagKey) {
        groups = [legendCatalog.acid, legendCatalog.base];
    } else if (legendCatalog[selected]) {
        groups = [legendCatalog[selected]];
    }

    return groups.map((group) => ({
        ...group,
        levels: group.levels.map((level) => ({
            ...level,
            color: getTagStroke(level.index),
        })),
    }));
});

const tooltipStyle = computed(() => ({
    left: `${tooltip.value.x}px`,
    top: `${tooltip.value.y}px`,
}));

const setSelectedTag = (value) => {
    selectedTag.value = value;
};

const updateTooltip = (event) => {
    if (!canvasRef.value || !canvasRef.value.contains(event.target)) {
        clearHover();
        return;
    }

    updateBondHover(event);
    const rect = canvasRef.value.getBoundingClientRect();
    tooltip.value = {
        x: event.clientX - rect.left + 14,
        y: event.clientY - rect.top + 14,
    };
};
</script>

<style src="./JsmeBridge.css"></style>
