import { apiRequest } from "@/lib/api-client";
import {
  personListResponseSchema,
  type PersonListResponse,
} from "@/schemas/person";

const PEOPLE_ENDPOINT = "/api/v1/people";

export async function listPeople(
  search?: string,
  signal?: AbortSignal,
): Promise<PersonListResponse> {
  const cleanedSearch = search?.trim();
  const queryString = cleanedSearch
    ? `?${new URLSearchParams({ search: cleanedSearch }).toString()}`
    : "";

  return apiRequest(`${PEOPLE_ENDPOINT}${queryString}`, {
    method: "GET",
    schema: personListResponseSchema,
    signal,
  });
}
