import "server-only";

import { createClient } from "@/lib/supabase/server";
import type Project from "@/models/Project";
import { cache } from "react";

export const getPublicProjects = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .order("display_order")
    .order("title")
    .order("id");
  if (error) throw error;
  return data;
});

export const getPublicProject = cache(async (slug: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return data;
});

export function projectTechnologies(project: Project) {
  if (!Array.isArray(project.tech_stack)) return [];

  return project.tech_stack.flatMap((item) =>
    item &&
    typeof item === "object" &&
    !Array.isArray(item) &&
    typeof item.name === "string" &&
    item.name.trim()
      ? [
          {
            name: item.name,
            icon: typeof item.icon === "string" ? item.icon : "link",
            description:
              typeof item.description === "string" ? item.description : "",
          },
        ]
      : [],
  );
}
