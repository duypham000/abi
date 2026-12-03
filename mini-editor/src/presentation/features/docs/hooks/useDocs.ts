import {
  useListDocsQuery,
  useCreateDocMutation,
  useDeleteDocMutation,
  type DeleteScope,
} from "@/infrastructure/api/docsApi";
import type { DocRequest } from "@/core/interfaces/docs";

export function useDocs(
  page = 0,
  size = 20,
  seriesId?: number,
  sortBy?: string,
  sortDirection?: string
) {
  const { data, isLoading, isFetching, refetch } = useListDocsQuery({
    seriesId,
    page,
    size,
    sortBy,
    sortDirection,
  });
  const [createDoc, { isLoading: isCreating }] = useCreateDocMutation();
  const [deleteDoc, { isLoading: isDeleting }] = useDeleteDocMutation();

  const docs = data?.items ?? [];
  const total = data?.total ?? 0;

  const handleCreate = (request: DocRequest) => createDoc(request).unwrap();
  const handleDelete = (id: number, scope: DeleteScope = "server") =>
    deleteDoc({ id, scope }).unwrap();

  return {
    docs,
    total,
    isLoading,
    isFetching,
    isCreating,
    isDeleting,
    createDoc: handleCreate,
    deleteDoc: handleDelete,
    refetch,
  };
}
