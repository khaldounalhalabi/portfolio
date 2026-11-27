"use client";
import EditSheet from "@/components/site-settings/edit-sheet";
import { Tables } from "@/integrations/supabase/database.types";

const TableActions = ({ setting }: { setting: Tables<"site_settings"> }) => {
  return (
    <div className={"flex flex-row items-center gap-2"}>
      <EditSheet setting={setting} />
    </div>
  );
};

export default TableActions;
