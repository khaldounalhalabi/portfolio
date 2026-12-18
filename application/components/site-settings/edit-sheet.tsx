"use client";

import Form from "@/components/forms/form";
import FormInput from "@/components/forms/form-input";
import FormTagsInput from "@/components/forms/form-tags-input";
import FormTextarea from "@/components/forms/form-textarea";
import FormTiptap from "@/components/forms/form-tiptap";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Json, Tables } from "@/integrations/supabase/database.types";
import { title } from "@/lib/utils";
import SiteSettingService from "@/services/SiteSettingService";
import { PencilIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

type SiteSettingRow = Tables<"site_settings">;

function getSettingType(structure: SiteSettingRow["structure"]) {
  return typeof structure === "object" && structure && "type" in structure
    ? structure.type
    : undefined;
}

function getValueSchema(setting: SiteSettingRow) {
  switch (getSettingType(setting.structure)) {
    case "string":
      return z.string().nonempty().min(1, "Value is required");
    case "array":
      return z
        .array(z.string().nonempty())
        .min(1, "At least one item is required")
        .nonoptional();
    case "paragraph":
      return z.string().nonempty().min(1, "Value is required");
    case "json":
      return z.string().transform((value, ctx): NonNullable<Json> => {
        try {
          const parsed = JSON.parse(value) as Json;
          if (parsed === null) {
            ctx.addIssue({ code: "custom", message: "Value cannot be null" });
            return z.NEVER;
          }
          return parsed;
        } catch {
          ctx.addIssue({ code: "custom", message: "Enter valid JSON" });
          return z.NEVER;
        }
      });
    default:
      return null;
  }
}

const SettingField = ({ setting }: { setting: SiteSettingRow }) => {
  switch (getSettingType(setting.structure)) {
    case "string":
      return <FormInput name="value" label="Value" />;
    case "array":
      return <FormTagsInput name="value" label="Value" />;
    case "paragraph":
      return <FormTiptap name="value" label="Value" minHeight="300px" />;
    case "json":
      return (
        <FormTextarea
          name="value"
          label="Value (JSON)"
          className="min-h-75 font-mono"
          spellCheck={false}
        />
      );
  }
};

const EditSheet = ({ setting }: { setting: SiteSettingRow }) => {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const valueSchema = getValueSchema(setting);

  if (!valueSchema) {
    const message = `Unsupported setting type: ${String(getSettingType(setting.structure) ?? "missing")}`;

    return (
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="icon" disabled aria-label={message}>
          <PencilIcon />
        </Button>
        <span className="text-sm text-muted-foreground">{message}</span>
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="secondary" size="icon">
          <PencilIcon />
        </Button>
      </SheetTrigger>
      <SheetContent className="flex flex-col gap-6 sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Edit: {title(setting.key)}</SheetTitle>
        </SheetHeader>
        <div className={"m-3"}>
          <Form
            validation={z.object({ value: valueSchema })}
            defaultValues={{
              value:
                getSettingType(setting.structure) === "json"
                  ? JSON.stringify(setting.value, null, 2)
                  : (setting.value as string | string[]),
            }}
            onSubmit={async (data) => {
              await SiteSettingService.make().update(setting.id, {
                value: data.value,
              });
            }}
            onSuccess={() => {
              toast.success("Setting updated");
              setOpen(false);
              router.refresh();
            }}
            withBackButton={false}
            revalidateOnSuccess
          >
            <SettingField setting={setting} />
          </Form>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export default EditSheet;
