import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import React from "react";
import ReactDOM from "react-dom";
import { Jsme } from "jsme-react";

export const useJsmeBridgeData = ({
    moleculeRef,
    containerRef,
    canvasRef,
    wrapperRef,
    moleculePath,
}) => {
    const hoveredAtom = ref(null);
    const hoveredBond = ref(null);
    const selectedAtom = ref(null);
    const selectedBondKey = ref(null);
    const editComment = ref("");
    const selectedOriginalComment = ref("");
    const draftEdits = ref([]);
    const isDraftModalOpen = ref(false);

    const atomInfoByMap = ref({});
    const atomRawByMap = ref({});
    const atomIndexToMap = ref({});
    const highlightAtomIndex = ref(null);
    const selectedTag = ref("");
    const combinedTagFlavor = ref("");
    const overlayViewBox = ref("");
    const mapTextPositions = ref({});
    const highlightCircle = ref(null);
    const atomCoordsByIndex = ref({});
    const molBounds = ref(null);
    const svgBounds = ref(null);
    const bondLengthEstimate = ref(null);
    const molToSvgTransform = ref(null);
    const overlaySize = ref({ width: 0, height: 0 });
    const totalAtoms = ref(0);
    const draftStorageKey = "jsme-comment-drafts";
    const getCanvasElement = () =>
        canvasRef?.value || wrapperRef?.value || null;
    const resolveFilePath = (path) => {
        if (!path) {
            return "";
        }
        if (typeof path === "string") {
            return path;
        }
        return typeof path.value === "string" ? path.value : "";
    };
    const filePathRef = computed(() => resolveFilePath(moleculePath));

    const mappedSmiles = computed(() => {
        const raw =
            moleculeRef.value?.smiles?.mapped ||
            moleculeRef.value?.smiles?.canonical ||
            "";
        return raw.replace(/\s+/g, "");
    });

    const atomdictSource = computed(
        () => moleculeRef.value?.substructures?.[0]?.atomdict || {}
    );
    const bondListSource = computed(
        () => moleculeRef.value?.substructures?.[0]?.bondlist || []
    );

    const atomKeyToMapNum = computed(() => {
        const mapping = {};
        Object.entries(atomdictSource.value || {}).forEach(([key, atom]) => {
            const mapNum = Number(atom?.atom_map_num);
            if (!Number.isFinite(mapNum) || mapNum <= 0) {
                return;
            }
            mapping[key] = mapNum;
        });

        return mapping;
    });

    const getBondKeyFromMapNums = (mapA, mapB) => {
        const left = Number(mapA);
        const right = Number(mapB);
        if (!Number.isFinite(left) || !Number.isFinite(right)) {
            return null;
        }
        return left < right ? `${left}-${right}` : `${right}-${left}`;
    };

    const bondInfoByKey = computed(() => {
        const info = {};
        const atomMap = atomKeyToMapNum.value;

        bondListSource.value.forEach((bond, index) => {
            const mapA = atomMap[bond?.a1];
            const mapB = atomMap[bond?.a2];
            const key = getBondKeyFromMapNums(mapA, mapB);
            if (!key) {
                return;
            }

            info[key] = {
                key,
                mapNums: [Number(mapA), Number(mapB)],
                comments: bond?.comments || "",
                tags: bond?.tags || {},
                kind: bond?.kind || "",
                rawIndex: index,
            };
        });

        return info;
    });

    const combinedTagKey = "nuc_elec";
    const acidBaseTagKey = "acid_base";
    const allTagsKey = "all";
    const combinedTagGroups = {
        [combinedTagKey]: new Set(["nucleophilic", "electrophilic"]),
        [acidBaseTagKey]: new Set(["acid", "base"]),
    };
    const tagLabelOverrides = {
        [combinedTagKey]: "亲核/亲电 (Nuc/Elec)",
        [acidBaseTagKey]: "酸/碱 (Acid/Base)",
        [allTagsKey]: "全部显示",
        protect: "保护基团 (Protect)",
        break: "断键位点 (Break)",
    };

    const normalizeRawTag = (tag) =>
        typeof tag === "string" ? tag.toLowerCase() : tag;

    const normalizeTagKey = (rawTag) => {
        const tag = normalizeRawTag(rawTag);
        for (const [combinedKey, keys] of Object.entries(combinedTagGroups)) {
            if (keys.has(tag)) {
                return combinedKey;
            }
        }

        return tag;
    };

    const normalizeTagValue = (value) =>
        typeof value === "string" ? value.toLowerCase() : value;

    const normalizeFlavor = (value) =>
        typeof value === "string" ? value.toLowerCase() : "";

    const tagValuePriority = {
        low: 1,
        medium: 2,
        high: 3,
        max: 4,
    };

    const getTagValueRank = (value) =>
        typeof value === "string" ? tagValuePriority[value] || 0 : 0;

    const mergeTagEntry = (currentEntry, nextEntry) => {
        if (!currentEntry) {
            return nextEntry;
        }

        const currentRank = getTagValueRank(currentEntry.value);
        const nextRank = getTagValueRank(nextEntry.value);

        if (nextRank > currentRank) {
            return nextEntry;
        }

        return currentEntry;
    };

    const tagAtomMap = computed(() => {
        const map = {};
        const atomdict = atomdictSource.value || {};

        Object.values(atomdict).forEach((atom) => {
            const tags = atom?.tags;
            if (!tags || typeof tags !== "object") {
                return;
            }

            const mapNum = Number(atom?.atom_map_num);
            if (!mapNum) {
                return;
            }

            Object.entries(tags).forEach(([rawTag, rawValue]) => {
                const normalizedTag = normalizeRawTag(rawTag);
                const tagKey = normalizeTagKey(normalizedTag);
                if (!map[tagKey]) {
                    map[tagKey] = {};
                }

                const normalizedValue = normalizeTagValue(rawValue);
                const nextEntry = {
                    tag: normalizedTag,
                    value: normalizedValue,
                };
                map[tagKey][mapNum] = mergeTagEntry(
                    map[tagKey][mapNum],
                    nextEntry
                );
            });
        });

        return map;
    });

    const bondTagMap = computed(() => {
        const map = {};
        Object.values(bondInfoByKey.value).forEach((bond) => {
            const tags = bond.tags;
            if (!tags || typeof tags !== "object") {
                return;
            }

            Object.entries(tags).forEach(([rawTag, rawValue]) => {
                const normalizedTag = normalizeRawTag(rawTag);
                const tagKey = normalizeTagKey(normalizedTag);
                if (!map[tagKey]) {
                    map[tagKey] = {};
                }

                const normalizedValue = normalizeTagValue(rawValue);
                const nextEntry = {
                    tag: normalizedTag,
                    value: normalizedValue,
                    bondKey: bond.key,
                };
                map[tagKey][bond.key] = mergeTagEntry(
                    map[tagKey][bond.key],
                    nextEntry
                );
            });
        });

        return map;
    });

    const tagOptions = computed(() => {
        const tagKeys = new Set([
            ...Object.keys(tagAtomMap.value),
            ...Object.keys(bondTagMap.value),
        ]);
        const options = Array.from(tagKeys)
            .sort()
            .map((tag) => ({
                value: tag,
                label: tagLabelOverrides[tag] || tag,
            }));

        if (options.length > 0) {
            options.unshift({
                value: allTagsKey,
                label: tagLabelOverrides[allTagsKey],
            });
        }

        return options;
    });

    const allTaggedMapNums = computed(() => {
        const mapNums = new Set();
        Object.values(tagAtomMap.value).forEach((map) => {
            Object.keys(map).forEach((mapNum) => {
                const numeric = Number(mapNum);
                if (Number.isFinite(numeric)) {
                    mapNums.add(numeric);
                }
            });
        });

        return Array.from(mapNums).sort((a, b) => a - b);
    });

    const allTaggedBondKeys = computed(() => {
        const keys = new Set();
        Object.values(bondTagMap.value).forEach((map) => {
            Object.keys(map).forEach((bondKey) => {
                if (bondKey) {
                    keys.add(bondKey);
                }
            });
        });

        return Array.from(keys).sort();
    });

    const selectedTagAtoms = computed(() => {
        if (!selectedTag.value) {
            return [];
        }

        if (selectedTag.value === allTagsKey) {
            return allTaggedMapNums.value;
        }

        const map = tagAtomMap.value[selectedTag.value] || {};
        const entries =
            selectedTag.value === combinedTagKey
                ? Object.entries(map).filter(([, entry]) => {
                      const flavor = normalizeFlavor(combinedTagFlavor.value);
                      if (!flavor) {
                          return true;
                      }
                      return entry?.tag === flavor;
                  })
                : Object.entries(map);
        return entries
            .map(([value]) => Number(value))
            .filter((value) => Number.isFinite(value))
            .sort((a, b) => a - b);
    });

    const selectedBondKeys = computed(() => {
        if (!selectedTag.value) {
            return [];
        }

        if (selectedTag.value === allTagsKey) {
            return allTaggedBondKeys.value;
        }

        const map = bondTagMap.value[selectedTag.value] || {};
        const entries =
            selectedTag.value === combinedTagKey
                ? Object.entries(map).filter(([, entry]) => {
                      const flavor = normalizeFlavor(combinedTagFlavor.value);
                      if (!flavor) {
                          return true;
                      }
                      return entry?.tag === flavor;
                  })
                : Object.entries(map);
        return entries.map(([key]) => key).sort();
    });

    const atomIndexList = computed(() => {
        const mapKeys =
            Object.keys(atomIndexToMap.value).length > 0
                ? Object.keys(atomIndexToMap.value)
                : Object.keys(atomCoordsByIndex.value);
        const indices = mapKeys
            .map((value) => Number(value))
            .filter((value) => !Number.isNaN(value))
            .sort((a, b) => a - b);

        if (indices.length > 0) {
            return indices;
        }

        if (totalAtoms.value > 0) {
            return Array.from(
                { length: totalAtoms.value },
                (_, index) => index + 1
            );
        }

        return [];
    });

    const mapNumToIndex = computed(() => {
        const mapping = {};
        Object.entries(atomIndexToMap.value).forEach(([index, mapNum]) => {
            const mapValue = Number(mapNum);
            const indexValue = Number(index);
            if (!Number.isFinite(mapValue) || !Number.isFinite(indexValue)) {
                return;
            }
            mapping[mapValue] = indexValue;
        });

        return mapping;
    });

    const highlightColorIndex = 3;
    const tagLevelColorIndex = {
        electrophilic: { low: 1, medium: 2, high: 3, max: 4 },
        nucleophilic: { low: 11, medium: 12, high: 13, max: 14 },
        base: { low: 21, medium: 22, high: 23, max: 24 },
        protect: { low: 31, medium: 32, high: 33, max: 34 },
        acid: { low: 41, medium: 42, high: 43, max: 44 },
        break: { low: 0, medium: 0, high: 0, max: 0 },
    };

    const getTagColorIndex = (tag, rawValue) => {
        const value = normalizeTagValue(rawValue);
        const normalizedTag = normalizeRawTag(tag);

        if (
            typeof value === "string" &&
            tagLevelColorIndex[normalizedTag] &&
            value in tagLevelColorIndex[normalizedTag]
        ) {
            return tagLevelColorIndex[normalizedTag][value];
        }

        const numericValue = Number(value);
        if (Number.isFinite(numericValue) && numericValue > 0) {
            return numericValue;
        }

        return highlightColorIndex;
    };

    const getTagStroke = (colorIndex) => {
        const normalized = Number(colorIndex);
        if (!Number.isFinite(normalized) || normalized <= 0) {
            return "var(--accent)";
        }
        return `var(--tag-color-${normalized}, var(--accent))`;
    };

    const pickTagEntry = (entries) => {
        let bestEntry = null;
        let bestRank = -1;
        let bestColor = -1;

        entries.forEach((entry) => {
            if (!entry) {
                return;
            }

            const rank = getTagValueRank(entry.value);
            const color = getTagColorIndex(entry.tag, entry.value);
            if (rank > bestRank || (rank === bestRank && color > bestColor)) {
                bestEntry = entry;
                bestRank = rank;
                bestColor = color;
            }
        });

        return bestEntry;
    };

    const highlightTargets = computed(() => {
        if (!selectedTag.value) {
            return [];
        }

        const mapNums = selectedTagAtoms.value;
        const mapToIndex = mapNumToIndex.value;
        const tagValues = tagAtomMap.value[selectedTag.value] || {};

        if (selectedTag.value === allTagsKey) {
            return mapNums.map((mapNum) => {
                const entries = Object.values(tagAtomMap.value)
                    .map((map) => map[mapNum])
                    .filter(Boolean);
                const entry = pickTagEntry(entries);
                const color = entry
                    ? getTagColorIndex(entry.tag, entry.value)
                    : highlightColorIndex;

                return {
                    index: mapToIndex[mapNum] || mapNum,
                    color,
                };
            });
        }

        return mapNums.map((mapNum) => ({
            index: mapToIndex[mapNum] || mapNum,
            color: getTagColorIndex(
                tagValues[mapNum]?.tag || selectedTag.value,
                tagValues[mapNum]?.value
            ),
        }));
    });

    const atomIndexBounds = computed(() => {
        if (atomIndexList.value.length === 0) {
            return {
                min: 1,
                max: 1,
                hasData: false,
            };
        }

        return {
            min: atomIndexList.value[0],
            max: atomIndexList.value[atomIndexList.value.length - 1],
            hasData: true,
        };
    });

    const draftCount = computed(() => draftEdits.value.length);

    const options =
        "oldlook,depict,nodepictaction,notoggle,marker,markermenu,atombg";
    const hoverCallbackName = `jsmeAtomHover_${Math.random()
        .toString(36)
        .slice(2, 10)}`;
    const structureCallbackName = `jsmeStructureChange_${Math.random()
        .toString(36)
        .slice(2, 10)}`;
    let jsmeInstance = null;
    let waitId = null;
    let isDisposed = false;
    let isConfigured = false;
    let hasMappedIndexes = false;
    let lastOverlayUpdate = 0;
    let resizeObserver = null;
    let isApplyingHighlight = false;
    let pendingSmiles = null;
    let lastAppliedSmiles = "";

    const clearHover = () => {
        hoveredAtom.value = null;
        hoveredBond.value = null;
    };

    const getAtomLabel = (mapNum) => `Atom ${mapNum}`;

    const getBondLabel = (bondKey) => {
        const info = bondInfoByKey.value[bondKey];
        if (info?.mapNums?.length === 2) {
            return `Bond ${info.mapNums[0]}-${info.mapNums[1]}`;
        }
        return `Bond ${bondKey}`;
    };

    const loadDraftsFromStorage = () => {
        if (typeof window === "undefined" || !window.localStorage) {
            return [];
        }

        try {
            const raw = window.localStorage.getItem(draftStorageKey);
            const parsed = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(parsed)) {
                return [];
            }

            return parsed
                .map((item) => {
                    if (item?.type === "bond" || item?.bondKey) {
                        const bondKey = item.bondKey || item.key;
                        if (!bondKey) {
                            return null;
                        }
                        return {
                            type: "bond",
                            bondKey,
                            bondMapNums: Array.isArray(item.bondMapNums)
                                ? item.bondMapNums
                                : item.bond_map_nums || [],
                            label: item.label || getBondLabel(bondKey),
                            originalComments: item.originalComments ?? "",
                            updatedComments: item.updatedComments ?? "",
                        };
                    }

                    const mapNum = Number(item.mapNum);
                    if (!Number.isFinite(mapNum)) {
                        return null;
                    }
                    return {
                        type: "atom",
                        mapNum,
                        label: item.label || getAtomLabel(mapNum),
                        originalComments: item.originalComments ?? "",
                        updatedComments: item.updatedComments ?? "",
                    };
                })
                .filter(Boolean);
        } catch (error) {
            console.warn("Failed to read comment drafts.", error);
            return [];
        }
    };

    const persistDrafts = () => {
        if (typeof window === "undefined" || !window.localStorage) {
            return;
        }

        try {
            window.localStorage.setItem(
                draftStorageKey,
                JSON.stringify(draftEdits.value)
            );
        } catch (error) {
            console.warn("Failed to persist comment drafts.", error);
        }
    };

    const getDraftIndex = (type, id) =>
        draftEdits.value.findIndex((entry) => {
            if (entry.type !== type) {
                return false;
            }
            if (type === "bond") {
                return entry.bondKey === id;
            }
            return entry.mapNum === id;
        });

    const getDraftForMapNum = (mapNum) => {
        const index = getDraftIndex("atom", mapNum);
        return index >= 0 ? draftEdits.value[index] : null;
    };

    const getDraftForBondKey = (bondKey) => {
        const index = getDraftIndex("bond", bondKey);
        return index >= 0 ? draftEdits.value[index] : null;
    };

    const upsertAtomDraft = (mapNum, originalComments, updatedComments) => {
        const normalizedOriginal = originalComments ?? "";
        const normalizedUpdated = updatedComments ?? "";
        const index = getDraftIndex("atom", mapNum);

        if (normalizedUpdated === normalizedOriginal) {
            if (index >= 0) {
                draftEdits.value.splice(index, 1);
                persistDrafts();
            }
            return;
        }

        const nextEntry = {
            type: "atom",
            mapNum,
            label: getAtomLabel(mapNum),
            originalComments: normalizedOriginal,
            updatedComments: normalizedUpdated,
        };

        if (index >= 0) {
            draftEdits.value.splice(index, 1, nextEntry);
        } else {
            draftEdits.value.push(nextEntry);
        }
        persistDrafts();
    };

    const upsertBondDraft = (
        bondKey,
        bondMapNums,
        originalComments,
        updatedComments
    ) => {
        const normalizedOriginal = originalComments ?? "";
        const normalizedUpdated = updatedComments ?? "";
        const index = getDraftIndex("bond", bondKey);

        if (normalizedUpdated === normalizedOriginal) {
            if (index >= 0) {
                draftEdits.value.splice(index, 1);
                persistDrafts();
            }
            return;
        }

        const nextEntry = {
            type: "bond",
            bondKey,
            bondMapNums,
            label: getBondLabel(bondKey),
            originalComments: normalizedOriginal,
            updatedComments: normalizedUpdated,
        };

        if (index >= 0) {
            draftEdits.value.splice(index, 1, nextEntry);
        } else {
            draftEdits.value.push(nextEntry);
        }
        persistDrafts();
    };

    const saveCurrentDraft = () => {
        if (selectedBondKey.value) {
            const bondKey = selectedBondKey.value;
            const bondInfo = bondInfoByKey.value[bondKey];
            const bondMapNums = bondInfo?.mapNums || [];
            upsertBondDraft(
                bondKey,
                bondMapNums,
                selectedOriginalComment.value,
                editComment.value
            );
            return;
        }

        if (selectedAtom.value) {
            const mapNum = Number(selectedAtom.value);
            if (!Number.isFinite(mapNum)) {
                return;
            }

            upsertAtomDraft(
                mapNum,
                selectedOriginalComment.value,
                editComment.value
            );
        }
    };

    const openDraftModal = () => {
        saveCurrentDraft();
        if (draftEdits.value.length > 0) {
            isDraftModalOpen.value = true;
        }
    };

    const closeDraftModal = () => {
        isDraftModalOpen.value = false;
    };

    const removeDraft = (draft) => {
        if (!draft) {
            return;
        }

        const type = draft.type;
        const id = type === "bond" ? draft.bondKey : draft.mapNum;
        if (!type || !id) {
            return;
        }

        const index = getDraftIndex(type, id);
        if (index >= 0) {
            draftEdits.value.splice(index, 1);
            persistDrafts();
            if (draftEdits.value.length === 0) {
                closeDraftModal();
            }
        }
    };

    const submitDrafts = async () => {
        saveCurrentDraft();
        if (draftEdits.value.length === 0) {
            return;
        }

        const filePath = filePathRef.value;
        const atomEdits = draftEdits.value.filter(
            (entry) => entry.type === "atom"
        );
        if (!filePath) {
            console.warn("Missing molecule file path for comment submission.");
            return;
        }
        if (atomEdits.length === 0) {
            console.warn("No atom comment drafts to submit.");
            return;
        }

        const payload = {
            file_path: filePath,
            items: atomEdits.map((entry) => ({
                atom_map_num: entry.mapNum,
                original_comments: entry.originalComments ?? "",
                updated_comments: entry.updatedComments ?? "",
            })),
        };
        console.log("1225  payload", payload);
        console.log("1225  atomEdits", atomEdits);

        try {
            const response = await fetch("http://localhost:5000/api/comments", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            if (!response.ok) {
                throw new Error(`Request failed: ${response.status}`);
            }

            draftEdits.value = draftEdits.value.filter(
                (entry) => entry.type !== "atom"
            );
            persistDrafts();
            closeDraftModal();
        } catch (error) {
            console.error("Failed to submit comment updates.", error);
        }
    };

    const formatTags = (tags) => {
        if (!tags || typeof tags !== "object") {
            return "";
        }

        const entries = Object.entries(tags);
        if (entries.length === 0) {
            return "";
        }

        return entries.map(([key, value]) => `${key}:${value}`).join(", ");
    };

    const buildAtomMaps = (atomdict) => {
        const infoMap = {};
        const rawMap = {};

        Object.entries(atomdict || {}).forEach(([key, atom]) => {
            const mapNum = Number(atom?.atom_map_num);
            if (!mapNum) {
                return;
            }

            rawMap[mapNum] = { key, ...atom };
            infoMap[mapNum] = {
                label: key,
                element: atom?.element || "",
                comments: atom?.comments || "",
                detail: formatTags(atom?.tags),
            };
        });

        atomRawByMap.value = rawMap;
        atomInfoByMap.value = infoMap;
    };

    const getAtomInfo = (mapNum) => {
        console.log("1224   mapNum", mapNum);

        if (atomInfoByMap.value[mapNum]) {
            return atomInfoByMap.value[mapNum];
        }

        return {
            label: getAtomLabel(mapNum),
            element: "Unknown",
            comments: "Atom",
            detail: "",
        };
    };

    const getBondInfo = (bondKey) => {
        const bond = bondInfoByKey.value[bondKey];
        if (bond) {
            return {
                label: getBondLabel(bondKey),
                comments: bond.comments || "",
                detail: formatTags(bond.tags),
            };
        }

        return {
            label: getBondLabel(bondKey),
            comments: "",
            detail: "",
        };
    };

    const handleAtomHover = (atomIndex) => {
        if (!atomIndex) {
            hoveredAtom.value = null;
            return;
        }

        const mapNum = atomIndexToMap.value[atomIndex] || atomIndex;

        const info = getAtomInfo(mapNum);

        hoveredAtom.value = {
            index: atomIndex,
            mapNum,
            ...info,
        };
        console.log("1225   hoveredAtom", hoveredAtom.value);
    };

    const selectHoveredAtom = (event) => {
        if (event?.target?.closest?.(".jsme-toolbar")) {
            return;
        }

        if (event) {
            event.preventDefault();
            event.stopPropagation();
            updateBondHover(event);
        }

        if (hoveredBond.value) {
            saveCurrentDraft();
            selectedAtom.value = null;
            selectedBondKey.value = hoveredBond.value.key;
            const info = getBondInfo(selectedBondKey.value);
            const existingDraft = getDraftForBondKey(selectedBondKey.value);
            selectedOriginalComment.value =
                existingDraft?.originalComments ?? info.comments ?? "";
            editComment.value =
                existingDraft?.updatedComments ?? info.comments ?? "";
            return;
        }

        if (!hoveredAtom.value) {
            clearSelectedAtom();
            return;
        }

        saveCurrentDraft();
        selectedBondKey.value = null;
        selectedAtom.value =
            hoveredAtom.value.mapNum || hoveredAtom.value.index;
        const info = getAtomInfo(selectedAtom.value);
        const existingDraft = getDraftForMapNum(selectedAtom.value);
        selectedOriginalComment.value =
            existingDraft?.originalComments ?? info.comments ?? "";
        editComment.value =
            existingDraft?.updatedComments ?? info.comments ?? "";
    };

    const clearSelectedAtom = () => {
        saveCurrentDraft();
        selectedAtom.value = null;
        selectedBondKey.value = null;
        selectedOriginalComment.value = "";
        editComment.value = "";
    };

    const selectedAtomLabel = computed(() => {
        if (selectedBondKey.value) {
            return getBondLabel(selectedBondKey.value);
        }

        if (!selectedAtom.value) {
            return "";
        }

        return getAtomInfo(selectedAtom.value).label || selectedAtom.value;
    });

    const updateMolToSvgTransform = () => {
        const bounds =
            svgBounds.value ||
            (overlaySize.value.width && overlaySize.value.height
                ? {
                      minX: 0,
                      minY: 0,
                      maxX: overlaySize.value.width,
                      maxY: overlaySize.value.height,
                  }
                : null);

        if (!molBounds.value || !bounds) {
            molToSvgTransform.value = null;
            return null;
        }

        const molWidth = molBounds.value.maxX - molBounds.value.minX;
        const molHeight = molBounds.value.maxY - molBounds.value.minY;
        const svgWidth = bounds.maxX - bounds.minX;
        const svgHeight = bounds.maxY - bounds.minY;

        if (!molWidth || !molHeight || !svgWidth || !svgHeight) {
            molToSvgTransform.value = null;
            return null;
        }

        const scaleX = svgWidth / molWidth;
        const scaleY = svgHeight / molHeight;
        const scale =
            Number.isFinite(scaleX) && Number.isFinite(scaleY)
                ? Math.min(scaleX, scaleY)
                : Number.isFinite(scaleX)
                ? scaleX
                : scaleY;

        if (!Number.isFinite(scale)) {
            molToSvgTransform.value = null;
            return null;
        }

        const scaledWidth = molWidth * scale;
        const scaledHeight = molHeight * scale;
        const offsetX =
            bounds.minX +
            (svgWidth - scaledWidth) / 2 -
            molBounds.value.minX * scale;
        const offsetY =
            bounds.minY +
            (svgHeight - scaledHeight) / 2 +
            molBounds.value.maxY * scale;

        molToSvgTransform.value = {
            scale,
            offsetX,
            offsetY,
        };
        return molToSvgTransform.value;
    };

    const getAtomSvgPosition = (atomIndex) => {
        const coords = atomCoordsByIndex.value[atomIndex];
        const transform = molToSvgTransform.value;
        if (!coords || !transform) {
            return null;
        }

        return {
            x: transform.offsetX + coords.x * transform.scale,
            y: transform.offsetY - coords.y * transform.scale,
        };
    };

    const bondSegmentsByKey = computed(() => {
        const segments = {};
        const mapToIndex = mapNumToIndex.value;

        Object.values(bondInfoByKey.value).forEach((bond) => {
            const [mapA, mapB] = bond.mapNums || [];
            const indexA = mapToIndex[mapA] || mapA;
            const indexB = mapToIndex[mapB] || mapB;
            const posA = getAtomSvgPosition(indexA);
            const posB = getAtomSvgPosition(indexB);
            if (!posA || !posB) {
                return;
            }

            segments[bond.key] = {
                key: bond.key,
                mapNums: [mapA, mapB],
                x1: posA.x,
                y1: posA.y,
                x2: posB.x,
                y2: posB.y,
            };
        });

        return segments;
    });

    const bondHighlightSegments = computed(() => {
        if (!selectedTag.value) {
            return [];
        }

        const segments = [];
        const segmentMap = bondSegmentsByKey.value;

        if (selectedTag.value === allTagsKey) {
            selectedBondKeys.value.forEach((bondKey) => {
                const segment = segmentMap[bondKey];
                if (!segment) {
                    return;
                }

                const entries = Object.values(bondTagMap.value)
                    .map((map) => map[bondKey])
                    .filter(Boolean);
                const entry = pickTagEntry(entries);
                const color = entry
                    ? getTagColorIndex(entry.tag, entry.value)
                    : highlightColorIndex;

                segments.push({ ...segment, color });
            });

            return segments;
        }

        const tagValues = bondTagMap.value[selectedTag.value] || {};
        selectedBondKeys.value.forEach((bondKey) => {
            const segment = segmentMap[bondKey];
            if (!segment) {
                return;
            }
            const entry = tagValues[bondKey];
            const color = getTagColorIndex(
                entry?.tag || selectedTag.value,
                entry?.value
            );
            segments.push({ ...segment, color });
        });

        return segments;
    });

    const bondHighlightStrokeWidth = computed(() => {
        const length = Number(bondLengthEstimate.value);
        if (!Number.isFinite(length) || length <= 0) {
            return 4;
        }
        return Math.max(length * 0.18, 3);
    });

    const getSvgScale = (svg) => {
        if (!svg) {
            return { scaleX: 1, scaleY: 1 };
        }

        const group = svg.querySelector("g[transform]");
        if (!group) {
            return { scaleX: 1, scaleY: 1 };
        }

        const transform = group.getAttribute("transform") || "";
        const scaleMatch = transform.match(/scale\(([^)]+)\)/i);
        if (!scaleMatch) {
            return { scaleX: 1, scaleY: 1 };
        }

        const parts = scaleMatch[1]
            .split(/[\s,]+/)
            .map((value) => Number(value))
            .filter((value) => Number.isFinite(value));
        if (parts.length === 0) {
            return { scaleX: 1, scaleY: 1 };
        }

        if (parts.length === 1) {
            return { scaleX: parts[0], scaleY: parts[0] };
        }

        return { scaleX: parts[0], scaleY: parts[1] };
    };

    const getSvgGeometry = (svg, scale = { scaleX: 1, scaleY: 1 }) => {
        const points = [];
        const lineLengths = [];
        const scaleX = Number.isFinite(scale.scaleX) ? scale.scaleX : 1;
        const scaleY = Number.isFinite(scale.scaleY) ? scale.scaleY : 1;

        svg.querySelectorAll("line").forEach((node) => {
            const x1 = parseFloat(node.getAttribute("x1"));
            const y1 = parseFloat(node.getAttribute("y1"));
            const x2 = parseFloat(node.getAttribute("x2"));
            const y2 = parseFloat(node.getAttribute("y2"));
            if ([x1, y1, x2, y2].some((value) => Number.isNaN(value))) {
                return;
            }
            const sx1 = x1 * scaleX;
            const sy1 = y1 * scaleY;
            const sx2 = x2 * scaleX;
            const sy2 = y2 * scaleY;
            points.push({ x: sx1, y: sy1 }, { x: sx2, y: sy2 });
            const length = Math.hypot(sx2 - sx1, sy2 - sy1);
            if (Number.isFinite(length) && length > 0) {
                lineLengths.push(length);
            }
        });

        svg.querySelectorAll("polyline, polygon").forEach((node) => {
            const raw = node.getAttribute("points") || "";
            raw.trim()
                .split(/\s+/)
                .forEach((pair) => {
                    const [xText, yText] = pair.split(",");
                    const x = parseFloat(xText);
                    const y = parseFloat(yText);
                    if (Number.isNaN(x) || Number.isNaN(y)) {
                        return;
                    }
                    points.push({ x: x * scaleX, y: y * scaleY });
                });
        });

        svg.querySelectorAll("text").forEach((node) => {
            const x = parseFloat(node.getAttribute("x"));
            const y = parseFloat(node.getAttribute("y"));
            if (Number.isNaN(x) || Number.isNaN(y)) {
                return;
            }
            points.push({ x: x * scaleX, y: y * scaleY });
        });

        if (points.length === 0) {
            return null;
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        points.forEach((point) => {
            minX = Math.min(minX, point.x);
            maxX = Math.max(maxX, point.x);
            minY = Math.min(minY, point.y);
            maxY = Math.max(maxY, point.y);
        });

        const bondLength =
            lineLengths.length > 0
                ? lineLengths.reduce((sum, value) => sum + value, 0) /
                  lineLengths.length
                : null;

        return {
            bounds: { minX, minY, maxX, maxY },
            bondLength,
        };
    };

    const parseViewBox = (viewBox) => {
        if (!viewBox) {
            return null;
        }

        const parts = viewBox
            .trim()
            .split(/\s+/)
            .map((value) => Number(value));
        if (parts.length !== 4 || parts.some((value) => Number.isNaN(value))) {
            return null;
        }

        return {
            minX: parts[0],
            minY: parts[1],
            maxX: parts[0] + parts[2],
            maxY: parts[1] + parts[3],
        };
    };

    const getPointerSvgPoint = (event) => {
        const target = getCanvasElement();
        if (!target) {
            return null;
        }

        const bounds = parseViewBox(overlayViewBox.value);
        if (!bounds || !overlaySize.value.width || !overlaySize.value.height) {
            return null;
        }

        const rect = target.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const width = overlaySize.value.width;
        const height = overlaySize.value.height;
        if (!width || !height) {
            return null;
        }
        if (x < 0 || y < 0 || x > width || y > height) {
            return null;
        }

        return {
            x: bounds.minX + (x / width) * (bounds.maxX - bounds.minX),
            y: bounds.minY + (y / height) * (bounds.maxY - bounds.minY),
        };
    };

    const getAtomHoverThreshold = (fontSize = null) => {
        const estimate = Number(bondLengthEstimate.value);
        const base =
            Number.isFinite(estimate) && estimate > 0
                ? Math.max(estimate * 0.35, 8)
                : 10;
        if (Number.isFinite(fontSize) && fontSize > 0) {
            return Math.max(base, fontSize * 1.2);
        }
        return base;
    };

    const findClosestMapNumber = (point) => {
        const entries = Object.entries(mapTextPositions.value || {});
        if (entries.length === 0) {
            return null;
        }

        let bestMapNum = null;
        let bestDistance = Infinity;
        let bestFontSize = null;

        entries.forEach(([mapText, position]) => {
            const mapNum = Number(mapText);
            const x = Number(position?.x);
            const y = Number(position?.y);
            if (
                !Number.isFinite(mapNum) ||
                !Number.isFinite(x) ||
                !Number.isFinite(y)
            ) {
                return;
            }

            const distance = Math.hypot(point.x - x, point.y - y);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestMapNum = mapNum;
                bestFontSize = position?.fontSize;
            }
        });

        if (!Number.isFinite(bestMapNum)) {
            return null;
        }

        const threshold = getAtomHoverThreshold(bestFontSize);
        if (bestDistance <= threshold) {
            return { mapNum: bestMapNum };
        }

        return null;
    };

    const findClosestAtomIndex = (point) => {
        const transform = molToSvgTransform.value;
        const entries = Object.entries(atomCoordsByIndex.value || {});
        if (!transform || entries.length === 0) {
            return null;
        }

        let bestIndex = null;
        let bestDistance = Infinity;

        entries.forEach(([indexText]) => {
            const index = Number(indexText);
            if (!Number.isFinite(index)) {
                return;
            }
            const pos = getAtomSvgPosition(index);
            if (!pos) {
                return;
            }
            const distance = Math.hypot(point.x - pos.x, point.y - pos.y);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestIndex = index;
            }
        });

        if (!Number.isFinite(bestIndex)) {
            return null;
        }

        const threshold = getAtomHoverThreshold();
        if (bestDistance <= threshold) {
            return { atomIndex: bestIndex };
        }

        return null;
    };

    const updateAtomHoverFromPointer = (event) => {
        if (!event) {
            return Boolean(hoveredAtom.value);
        }

        const point = getPointerSvgPoint(event);
        if (!point) {
            return Boolean(hoveredAtom.value);
        }

        const hasMapPositions =
            Object.keys(mapTextPositions.value || {}).length > 0;
        const hasCoords = Object.keys(atomCoordsByIndex.value || {}).length > 0;
        if (!hasMapPositions && !hasCoords) {
            return Boolean(hoveredAtom.value);
        }

        let mapNum = null;
        let atomIndex = null;

        const mapMatch = findClosestMapNumber(point);
        if (mapMatch) {
            mapNum = mapMatch.mapNum;
            atomIndex = mapNumToIndex.value[mapNum] || mapNum;
        } else {
            const atomMatch = findClosestAtomIndex(point);
            if (atomMatch) {
                atomIndex = atomMatch.atomIndex;
                mapNum = atomIndexToMap.value[atomIndex] || atomIndex;
            }
        }

        if (!Number.isFinite(mapNum) || mapNum <= 0) {
            hoveredAtom.value = null;
            return false;
        }

        const info = getAtomInfo(mapNum);
        hoveredAtom.value = {
            index: atomIndex || mapNum,
            mapNum,
            ...info,
        };
        return true;
    };

    const getDistanceToSegment = (point, a, b) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        if (dx === 0 && dy === 0) {
            return Math.hypot(point.x - a.x, point.y - a.y);
        }

        const t =
            ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy);
        const clamped = Math.max(0, Math.min(1, t));
        const projX = a.x + clamped * dx;
        const projY = a.y + clamped * dy;
        return Math.hypot(point.x - projX, point.y - projY);
    };

    const updateBondHover = (event) => {
        if (updateAtomHoverFromPointer(event)) {
            hoveredBond.value = null;
            return;
        }

        const point = getPointerSvgPoint(event);
        if (!point) {
            hoveredBond.value = null;
            return;
        }

        const segments = Object.values(bondSegmentsByKey.value);
        if (segments.length === 0) {
            hoveredBond.value = null;
            return;
        }

        const threshold = Number.isFinite(bondLengthEstimate.value)
            ? Math.max(bondLengthEstimate.value * 0.25, 6)
            : 8;
        let best = null;
        let bestDistance = Infinity;

        segments.forEach((segment) => {
            const distance = getDistanceToSegment(
                point,
                { x: segment.x1, y: segment.y1 },
                { x: segment.x2, y: segment.y2 }
            );
            if (distance < bestDistance) {
                bestDistance = distance;
                best = segment;
            }
        });

        if (!best || bestDistance > threshold) {
            hoveredBond.value = null;
            return;
        }

        const info = getBondInfo(best.key);
        hoveredBond.value = {
            key: best.key,
            label: info.label,
            comments: info.comments,
            detail: info.detail,
            mapNums: best.mapNums,
        };
    };

    const updateOverlaySize = () => {
        const target = getCanvasElement();
        if (!target) {
            return;
        }

        const rect = target.getBoundingClientRect();
        if (!rect.width || !rect.height) {
            return;
        }

        overlaySize.value = {
            width: rect.width,
            height: rect.height,
        };
    };

    const updateAtomDataFromApplet = () => {
        const applet = jsmeInstance?.jsmeApplet;
        if (!applet || typeof applet.totalNumberOfAtoms !== "function") {
            return false;
        }

        const atomCount = Number(applet.totalNumberOfAtoms());
        if (!Number.isFinite(atomCount) || atomCount <= 0) {
            return false;
        }

        const coords = {};
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        if (typeof applet.getAtom === "function") {
            for (let i = 1; i <= atomCount; i += 1) {
                let atom = applet.getAtom(1, i);
                let x = Number(atom?.x);
                let y = Number(atom?.y);
                if (!Number.isFinite(x) || !Number.isFinite(y)) {
                    atom = applet.getAtom(0, i);
                    x = Number(atom?.x);
                    y = Number(atom?.y);
                }
                if (!Number.isFinite(x) || !Number.isFinite(y)) {
                    continue;
                }
                coords[i] = { x, y };
                minX = Math.min(minX, x);
                maxX = Math.max(maxX, x);
                minY = Math.min(minY, y);
                maxY = Math.max(maxY, y);
            }
        }

        if (Object.keys(coords).length === 0) {
            return false;
        }

        totalAtoms.value = atomCount;
        atomCoordsByIndex.value = coords;
        molBounds.value = { minX, minY, maxX, maxY };
        updateMolToSvgTransform();
        return true;
    };

    const normalizeHighlightTargets = (atomIndexes) => {
        const raw = Array.isArray(atomIndexes) ? atomIndexes : [atomIndexes];
        const normalized = [];

        raw.forEach((value) => {
            if (value && typeof value === "object") {
                const index = Number(
                    value.index ?? value.atomIndex ?? value.map ?? value
                );
                const colorValue = Number(value.color ?? value.colorIndex);
                if (Number.isFinite(index) && index > 0) {
                    normalized.push({
                        index,
                        color:
                            Number.isFinite(colorValue) && colorValue > 0
                                ? colorValue
                                : highlightColorIndex,
                    });
                }
                return;
            }

            const index = Number(value);
            if (Number.isFinite(index) && index > 0) {
                normalized.push({ index, color: highlightColorIndex });
            }
        });

        const deduped = new Map();
        normalized.forEach((item) => {
            deduped.set(item.index, item);
        });

        return Array.from(deduped.values());
    };

    const applyJsmeHighlight = (atomIndexes) => {
        const applet = jsmeInstance?.jsmeApplet;
        if (!applet) {
            return false;
        }

        if (isApplyingHighlight) {
            return false;
        }

        isApplyingHighlight = true;
        try {
            const targets = normalizeHighlightTargets(atomIndexes);
            if (targets.length === 0) {
                if (applet.resetAtomColors) {
                    applet.resetAtomColors(1);
                }
                if (applet.setAtomToHighLight) {
                    applet.setAtomToHighLight(1, 0);
                }
                return false;
            }
            if (applet.resetAtomColors && applet.setAtomBackgroundColors) {
                applet.resetAtomColors(1);
                const payload = targets
                    .map(({ index, color }) => `${index},${color}`)
                    .join(",");
                applet.setAtomBackgroundColors(1, payload);
            }

            return true;
        } finally {
            isApplyingHighlight = false;
        }
    };

    const updateAtomIndexMap = () => {
        const hasCoords = Object.keys(atomCoordsByIndex.value).length > 0;
        if (hasMappedIndexes && hasCoords) {
            return true;
        }

        const molFile = jsmeInstance?.jsmeApplet?.molFile?.(true);
        if (!molFile) {
            const atomReady = updateAtomDataFromApplet();
            if (atomReady) {
                hasMappedIndexes = true;
            }
            return atomReady;
        }

        const map = {};
        const coords = {};
        const lines = molFile.split(/\r?\n/);
        let inAtomBlock = false;
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (const line of lines) {
            if (line.includes("BEGIN ATOM")) {
                inAtomBlock = true;
                continue;
            }

            if (line.includes("END ATOM")) {
                break;
            }

            if (!inAtomBlock) {
                continue;
            }

            const atomMatch = line.match(
                /^\s*M  V30\s+(\d+)\s+\S+\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/i
            );
            if (atomMatch) {
                const atomIndex = Number(atomMatch[1]);
                const x = Number(atomMatch[2]);
                const y = Number(atomMatch[3]);
                if (
                    Number.isFinite(atomIndex) &&
                    Number.isFinite(x) &&
                    Number.isFinite(y)
                ) {
                    coords[atomIndex] = { x, y };
                    minX = Math.min(minX, x);
                    maxX = Math.max(maxX, x);
                    minY = Math.min(minY, y);
                    maxY = Math.max(maxY, y);
                }
            }

            const mapMatch = line.match(/\bMAP=(\d+)/);
            if (mapMatch && atomMatch) {
                map[Number(atomMatch[1])] = Number(mapMatch[1]);
            }
        }

        if (Object.keys(coords).length === 0) {
            const countsLineV3000 = lines.find((line) =>
                line.trim().startsWith("M  V30 COUNTS")
            );
            if (countsLineV3000) {
                const parts = countsLineV3000.trim().split(/\s+/);
                if (parts.length >= 5) {
                    const v3000AtomCount = Number(parts[3]);
                    if (Number.isFinite(v3000AtomCount) && v3000AtomCount > 0) {
                        totalAtoms.value = v3000AtomCount;
                    }
                }
            }

            const countsIndex = lines.findIndex((line) =>
                line.includes("V2000")
            );
            if (countsIndex !== -1) {
                const countsLine = lines[countsIndex];
                const atomCount = Number.parseInt(countsLine.slice(0, 3), 10);
                if (Number.isFinite(atomCount) && atomCount > 0) {
                    totalAtoms.value = atomCount;
                    for (let i = 0; i < atomCount; i += 1) {
                        const line = lines[countsIndex + 1 + i];
                        if (!line) {
                            break;
                        }
                        const x = Number.parseFloat(line.slice(0, 10));
                        const y = Number.parseFloat(line.slice(10, 20));
                        if (!Number.isFinite(x) || !Number.isFinite(y)) {
                            continue;
                        }
                        const atomIndex = i + 1;
                        coords[atomIndex] = { x, y };
                        const mapField =
                            line.length >= 63 ? line.slice(60, 63) : "";
                        const mapNum = Number.parseInt(mapField.trim(), 10);
                        if (Number.isFinite(mapNum) && mapNum > 0) {
                            map[atomIndex] = mapNum;
                        }
                        minX = Math.min(minX, x);
                        maxX = Math.max(maxX, x);
                        minY = Math.min(minY, y);
                        maxY = Math.max(maxY, y);
                    }
                }
            }
        }

        let coordCount = Object.keys(coords).length;
        if (coordCount > 0) {
            atomCoordsByIndex.value = coords;
            molBounds.value = { minX, minY, maxX, maxY };
            updateMolToSvgTransform();
            totalAtoms.value = coordCount;
        } else {
            const atomReady = updateAtomDataFromApplet();
            if (atomReady) {
                coordCount = Object.keys(atomCoordsByIndex.value).length;
            }
        }

        if (Object.keys(map).length === 0) {
            const fallbackMap = {};
            const matches = [
                ...mappedSmiles.value.matchAll(/\[[^\]]*?:\s*(\d+)\]/g),
            ];
            matches.forEach((match, index) => {
                fallbackMap[index + 1] = Number(match[1]);
            });

            if (Object.keys(fallbackMap).length === 0) {
                if (coordCount > 0) {
                    hasMappedIndexes = true;
                    return true;
                }
                return false;
            }

            atomIndexToMap.value = fallbackMap;
            totalAtoms.value = Object.keys(fallbackMap).length;
            if (coordCount === 0) {
                updateAtomDataFromApplet();
            }
            hasMappedIndexes = true;
            return true;
        }

        atomIndexToMap.value = map;
        totalAtoms.value = Object.keys(map).length || totalAtoms.value;
        hasMappedIndexes = true;

        return true;
    };

    const updateOverlayFromSvg = (force = false) => {
        const now = performance.now();
        if (!force && now - lastOverlayUpdate < 50) {
            return false;
        }

        lastOverlayUpdate = now;
        const svg = containerRef?.value?.querySelector("svg");
        updateOverlaySize();
        if (!svg && !overlaySize.value.width) {
            return false;
        }

        const viewBox = svg?.getAttribute("viewBox");
        if (viewBox) {
            overlayViewBox.value = viewBox;
        } else {
            const width = svg ? parseFloat(svg.getAttribute("width")) || 0 : 0;
            const height = svg
                ? parseFloat(svg.getAttribute("height")) || 0
                : 0;
            if (width && height) {
                overlayViewBox.value = `0 0 ${width} ${height}`;
            } else if (svg) {
                const rect = svg.getBoundingClientRect();
                if (rect.width && rect.height) {
                    overlayViewBox.value = `0 0 ${rect.width} ${rect.height}`;
                }
            }
        }

        if (
            !overlayViewBox.value &&
            overlaySize.value.width &&
            overlaySize.value.height
        ) {
            overlayViewBox.value = `0 0 ${overlaySize.value.width} ${overlaySize.value.height}`;
        }

        const textNodes = svg ? svg.querySelectorAll("text") : [];
        const svgScale = svg ? getSvgScale(svg) : { scaleX: 1, scaleY: 1 };
        const positions = {};
        textNodes.forEach((node) => {
            const rawFill = (node.getAttribute("fill") || node.style.fill || "")
                .replace(/\s+/g, "")
                .toLowerCase();
            const isMapColor =
                rawFill === "rgb(255,0,255)" ||
                rawFill === "#ff00ff" ||
                rawFill === "magenta";

            if (!isMapColor) {
                return;
            }

            const content = node.textContent?.trim() || "";
            const mapNum = Number(content);
            if (!mapNum) {
                return;
            }

            const x = parseFloat(node.getAttribute("x"));
            const y = parseFloat(node.getAttribute("y"));
            if (Number.isNaN(x) || Number.isNaN(y)) {
                return;
            }

            const fontSize = parseFloat(node.getAttribute("font-size")) || null;
            positions[mapNum] = {
                x: x * svgScale.scaleX,
                y: y * svgScale.scaleY,
                fontSize: fontSize ? fontSize * svgScale.scaleX : null,
            };
        });

        mapTextPositions.value = positions;
        const geometry = svg ? getSvgGeometry(svg, svgScale) : null;
        if (geometry) {
            svgBounds.value = geometry.bounds;
            bondLengthEstimate.value = geometry.bondLength;
        } else if (overlayViewBox.value) {
            svgBounds.value = parseViewBox(overlayViewBox.value);
        }
        updateMolToSvgTransform();
        return Boolean(overlayViewBox.value);
    };

    const attachHoverCallback = (applet) => {
        if (
            !applet ||
            typeof applet.setNotifyAtomHighLightChangeJSfunction !== "function"
        ) {
            return false;
        }

        window[hoverCallbackName] = (molIndex, atomIndex) => {
            handleAtomHover(atomIndex);
        };

        applet.setNotifyAtomHighLightChangeJSfunction(hoverCallbackName);
        if (typeof applet.setCallBack === "function") {
            window[structureCallbackName] = () => {
                if (isApplyingHighlight) {
                    return;
                }
                hasMappedIndexes = false;
                updateAtomIndexMap();
                updateOverlayFromSvg(true);
                applyJsmeHighlight(highlightTargets.value);
            };
            applet.setCallBack(
                "AfterStructureModified",
                window[structureCallbackName]
            );
        }
        return true;
    };

    const resetEditorState = () => {
        hasMappedIndexes = false;
        atomIndexToMap.value = {};
        overlayViewBox.value = "";
        mapTextPositions.value = {};
        highlightCircle.value = null;
        atomCoordsByIndex.value = {};
        molBounds.value = null;
        svgBounds.value = null;
        bondLengthEstimate.value = null;
        molToSvgTransform.value = null;
        overlaySize.value = { width: 0, height: 0 };
        totalAtoms.value = 0;
    };

    const applyPendingSmiles = () => {
        if (pendingSmiles === null) {
            return false;
        }

        if (!jsmeInstance?.jsmeApplet?.readGenericMolecularInput) {
            return false;
        }

        const nextSmiles = pendingSmiles;
        pendingSmiles = null;
        resetEditorState();
        lastAppliedSmiles = nextSmiles;
        jsmeInstance.jsmeApplet.readGenericMolecularInput(nextSmiles);
        return true;
    };

    const waitForApplet = () => {
        if (isDisposed) {
            waitId = null;
            return;
        }

        if (jsmeInstance && jsmeInstance.jsmeApplet) {
            if (!isConfigured) {
                isConfigured = attachHoverCallback(jsmeInstance.jsmeApplet);
            }
            applyPendingSmiles();
            const mappedReady = updateAtomIndexMap();
            const overlayReady = updateOverlayFromSvg();
            applyJsmeHighlight(highlightTargets.value);
            if (mappedReady && overlayReady && pendingSmiles === null) {
                waitId = null;
                return;
            }
            waitId = window.requestAnimationFrame(waitForApplet);
            return;
        }

        waitId = window.requestAnimationFrame(waitForApplet);
    };

    const renderEditor = () => {
        if (!containerRef?.value) {
            return;
        }

        if (waitId) {
            window.cancelAnimationFrame(waitId);
            waitId = null;
        }

        resetEditorState();

        const element = React.createElement(Jsme, {
            width: "420px",
            height: "320px",
            options,
            smiles: mappedSmiles.value,
            src: "/jsme/jsme.nocache.js",
        });

        isConfigured = false;
        pendingSmiles = null;
        lastAppliedSmiles = mappedSmiles.value;
        jsmeInstance = ReactDOM.render(element, containerRef.value);
        waitForApplet();
    };

    onMounted(() => {
        draftEdits.value = loadDraftsFromStorage();
        renderEditor();
        updateOverlaySize();
        const resizeTarget = getCanvasElement();
        if (window.ResizeObserver && resizeTarget) {
            resizeObserver = new ResizeObserver(() => {
                updateOverlaySize();
                updateMolToSvgTransform();
            });
            resizeObserver.observe(resizeTarget);
        }
    });

    watch(
        atomdictSource,
        (value) => {
            buildAtomMaps(value);
        },
        { immediate: true }
    );

    watch(
        tagOptions,
        (options) => {
            if (!options.some((option) => option.value === selectedTag.value)) {
                selectedTag.value = "";
            }
        },
        { immediate: true }
    );

    watch(
        draftEdits,
        () => {
            persistDrafts();
        },
        { deep: true }
    );

    watch(mappedSmiles, (value) => {
        if (value === lastAppliedSmiles) {
            return;
        }

        if (jsmeInstance?.jsmeApplet?.readGenericMolecularInput) {
            resetEditorState();
            lastAppliedSmiles = value;
            jsmeInstance.jsmeApplet.readGenericMolecularInput(value);
            waitForApplet();
            return;
        }

        pendingSmiles = value;
        if (!waitId) {
            waitForApplet();
        }
    });

    watch(atomIndexList, (values) => {
        if (values.length === 0) {
            highlightAtomIndex.value = null;
            return;
        }

        if (!values.includes(Number(highlightAtomIndex.value))) {
            highlightAtomIndex.value = values[0];
        }
    });

    watch(highlightTargets, () => {
        applyJsmeHighlight(highlightTargets.value);
        updateOverlayFromSvg(true);
    });

    onBeforeUnmount(() => {
        isDisposed = true;
        saveCurrentDraft();
        if (waitId) {
            window.cancelAnimationFrame(waitId);
        }
        console.log("1224   onBeforeUnmount");

        if (resizeObserver) {
            resizeObserver.disconnect();
            resizeObserver = null;
        }

        if (jsmeInstance?.jsmeApplet?.setNotifyAtomHighLightChangeJSfunction) {
            console.log("1224   onBeforeUnmount");

            jsmeInstance.jsmeApplet.setNotifyAtomHighLightChangeJSfunction(
                null
            );
        }

        if (jsmeInstance?.jsmeApplet?.resetAtomColors) {
            jsmeInstance.jsmeApplet.resetAtomColors(1);
        }

        if (window[hoverCallbackName]) {
            try {
                delete window[hoverCallbackName];
            } catch (error) {
                window[hoverCallbackName] = undefined;
            }
        }
        if (window[structureCallbackName]) {
            try {
                delete window[structureCallbackName];
            } catch (error) {
                window[structureCallbackName] = undefined;
            }
        }

        if (containerRef?.value) {
            ReactDOM.unmountComponentAtNode(containerRef.value);
        }
    });

    return {
        hoveredAtom,
        hoveredBond,
        selectedAtom,
        selectedBondKey,
        editComment,
        selectedOriginalComment,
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
    };
};
