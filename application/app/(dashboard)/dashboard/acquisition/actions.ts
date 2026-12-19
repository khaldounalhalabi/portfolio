"use server";

import {
  getAcquisitionPipeline,
  parseFilters,
  type PipelineResult,
} from "@/lib/acquisition/data";

export async function filterPipeline(
  _previous: PipelineResult,
  formData: FormData,
) {
  const filters = parseFilters(
    Object.fromEntries(
      ["scope", "status", "channel", "q", "page"].map((key) => {
        const value = formData.get(key);
        return [key, typeof value === "string" ? value : undefined];
      }),
    ),
  );
  return getAcquisitionPipeline(filters);
}
