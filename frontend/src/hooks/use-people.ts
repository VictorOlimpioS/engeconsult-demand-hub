import { useQuery } from "@tanstack/react-query";

import type { ApiError } from "@/lib/api-client";
import type { PersonListResponse } from "@/schemas/person";
import { listPeople } from "@/services/people";

export const PEOPLE_QUERY_KEY = ["people"] as const;

export function usePeopleList() {
  return useQuery<PersonListResponse, ApiError>({
    queryKey: PEOPLE_QUERY_KEY,
    queryFn: ({ signal }) => listPeople(undefined, signal),
    staleTime: 60_000,
  });
}
