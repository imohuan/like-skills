<script setup lang="ts">
import { Toaster } from "vue-sonner"
import HomeView from "./views/HomeView.vue"
</script>

<template>
  <HomeView />
  <Toaster position="top-right" rich-colors close-button />
</template>