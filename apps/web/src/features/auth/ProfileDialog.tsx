import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { issueFieldErrors, type FieldErrors } from "../../api/errors";
import type { User } from "../../api/gen";
import { getMeQueryKey } from "../../api/gen/@tanstack/react-query.gen";
import { zUpdateMeBody } from "../../api/gen/zod.gen";
import { mutations } from "../../api/mutations";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Form } from "../../ui/Form";
import { FormError } from "../../ui/FormError";
import { TextField } from "../../ui/TextField";
import { showToast } from "../../ui/Toasts";

type ProfileDialogProps = {
  user: User;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
};

export function ProfileDialog({
  user,
  isOpen,
  onOpenChange,
}: ProfileDialogProps) {
  return (
    <Dialog title="Edit profile" isOpen={isOpen} onOpenChange={onOpenChange}>
      {({ close }) => <ProfileForm user={user} close={close} />}
    </Dialog>
  );
}

function ProfileForm({ user, close }: { user: User; close: () => void }) {
  const queryClient = useQueryClient();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const save = useMutation({
    ...mutations.updateMe(),
    onSuccess: (updated) => {
      // The header reads the profile from this query, so the new name and photo show at once.
      queryClient.setQueryData(getMeQueryKey(), updated);
      close();
      showToast({ title: "Profile saved", tone: "success" });
    },
    onError: (error) => setFieldErrors(error.fieldErrors),
  });

  function submit(values: Record<string, string>) {
    const photo = values.avatar_url?.trim() ?? "";
    // The API refuses other links too. Checking here saves a round trip and names the fix.
    if (photo !== "" && !photo.startsWith("https://")) {
      setFieldErrors({
        avatar_url: "Use a link that starts with https://.",
      });
      return;
    }
    const parsed = zUpdateMeBody.safeParse({
      name: values.name?.trim(),
      avatar_url: photo === "" ? null : photo,
    });
    if (!parsed.success) {
      setFieldErrors(issueFieldErrors(parsed.error.issues));
      return;
    }
    setFieldErrors({});
    save.mutate({ body: parsed.data });
  }

  return (
    <Form label="Edit profile" errors={fieldErrors} onSubmit={submit}>
      <TextField
        label="Name"
        name="name"
        defaultValue={user.name}
        autoComplete="name"
        isRequired
      />
      <TextField
        label="Photo link (https)"
        name="avatar_url"
        type="url"
        defaultValue={user.avatar_url ?? ""}
        description="A link to a square picture. Leave empty to show your initial."
        autoComplete="photo"
      />
      <FormError
        message={
          save.error && Object.keys(save.error.fieldErrors).length === 0
            ? save.error.message
            : null
        }
      />
      <div className="flex justify-end gap-2">
        <Button variant="quiet" onPress={close}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isPending={save.isPending}>
          Save profile
        </Button>
      </div>
    </Form>
  );
}
