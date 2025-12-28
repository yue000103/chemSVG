<template>
    <div class="app">
        <section class="grid">
            <div v-if="isLoading" class="card">Loading molecules...</div>
            <div v-else-if="loadError" class="card">{{ loadError }}</div>
            <div v-else-if="filePaths.length === 0" class="card">
                No molecule files found.
            </div>
            <JsmeBridge
                v-for="path in filePaths"
                :key="path"
                :molecule-path="path"
                :show-tags="showTags"
            />
        </section>
    </div>
</template>

<script setup>
import { onMounted, ref } from "vue";
import JsmeBridge from "./components/JsmeBridge.vue";

const filePaths = ref([]);
const isLoading = ref(true);
const loadError = ref("");
const showTags = true;

const fetchFilePaths = async () => {
    isLoading.value = true;
    loadError.value = "";
    try {
        const response = await fetch("http://localhost:5000/api/file");
        if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
        }
        const data = await response.json();
        if (!Array.isArray(data)) {
            throw new Error("Invalid response payload.");
        }
        filePaths.value = data.filter(
            (item) => typeof item === "string" && item.trim()
        );
    } catch (error) {
        console.warn("Failed to fetch file list.", error);
        loadError.value = "Failed to load molecule files.";
        filePaths.value = [];
    } finally {
        isLoading.value = false;
    }
};

onMounted(() => {
    fetchFilePaths();
});
</script>

<style scoped>
.app {
    padding: 32px 24px 60px;
    max-width: 1200px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 28px;
}

.hero {
    display: grid;
    grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
    gap: 24px;
    align-items: stretch;
    animation: rise 0.6s ease forwards;
}

.hero-copy {
    padding: 28px;
    border-radius: 24px;
    background: var(--card);
    box-shadow: var(--shadow);
    border: 1px solid var(--line);
    position: relative;
    overflow: hidden;
}

.hero-copy::after {
    content: "";
    position: absolute;
    inset: 0;
    background: linear-gradient(
        120deg,
        rgba(242, 117, 59, 0.08),
        transparent 70%
    );
    pointer-events: none;
}

.eyebrow {
    text-transform: uppercase;
    letter-spacing: 0.2em;
    font-size: 0.75rem;
    color: var(--teal);
    font-weight: 600;
    margin: 0 0 12px;
}

h1 {
    margin: 0 0 12px;
    font-family: var(--font-display);
    font-size: clamp(2rem, 2.4vw + 1.3rem, 3.2rem);
}

.subtitle {
    margin: 0 0 20px;
    color: var(--muted);
    font-size: 1.05rem;
    max-width: 520px;
}

.hero-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}

.hero-chips span {
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(47, 111, 115, 0.1);
    color: var(--teal);
    font-size: 0.85rem;
    font-weight: 600;
    border: 1px solid rgba(47, 111, 115, 0.18);
}

.hero-panel {
    padding: 24px;
    border-radius: 24px;
    border: 1px solid rgba(242, 117, 59, 0.35);
    background: linear-gradient(
        160deg,
        rgba(242, 117, 59, 0.14),
        rgba(255, 255, 255, 0.86)
    );
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    animation: rise 0.7s ease forwards;
}

.panel-label {
    font-size: 0.85rem;
    text-transform: uppercase;
    letter-spacing: 0.18em;
    color: var(--accent-deep);
    margin-bottom: 10px;
    font-weight: 600;
}

.panel-smiles {
    font-family: "Courier New", monospace;
    font-size: 1.15rem;
    background: rgba(255, 255, 255, 0.7);
    padding: 12px;
    border-radius: 12px;
    border: 1px solid rgba(204, 85, 36, 0.2);
    word-break: break-all;
}

.panel-note {
    margin-top: 14px;
    color: var(--muted);
    font-size: 0.9rem;
}

.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
    gap: 22px;
}

.card {
    background: var(--card);
    border-radius: 24px;
    padding: 22px;
    border: 1px solid var(--line);
    box-shadow: var(--shadow);
    animation: rise 0.7s ease forwards;
}

.card:nth-child(2) {
    animation-delay: 0.12s;
}

.card-header h2 {
    margin: 0 0 6px;
    font-size: 1.4rem;
}

.card-header p {
    margin: 0 0 18px;
    color: var(--muted);
}

.hint {
    margin-top: 12px;
    font-size: 0.85rem;
    color: var(--muted);
}

@keyframes rise {
    from {
        opacity: 0;
        transform: translateY(18px);
    }
    to {
        opacity: 1;
        transform: translateY(0);
    }
}

@media (max-width: 900px) {
    .hero {
        grid-template-columns: 1fr;
    }

    .panel-smiles {
        font-size: 1rem;
    }
}
</style>
