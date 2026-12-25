import { apiRequest } from "@/lib/api-client";
import {
  demandListResponseSchema,
  demandResponseSchema,
  type DemandListParams,
  type DemandListResponse,
  type DemandResponse,
  type DemandWritePayload,
} from "@/schemas/demand";

const DEMANDS_ENDPOINT = "/api/v1/demands";

function buildDemandListQueryString(params: DemandListParams): string {
  const searchParams = new URLSearchParams();

  if (params.page !== undefined) {
    searchParams.set("page", String(params.page));
  }
  if (params.page_size !== undefined) {
    searchParams.set("page_size", String(params.page_size));
  }
  if (params.area_code) {
    searchParams.set("area_code", params.area_code);
  }
  if (params.status) {
    searchParams.set("status", params.status);
  }

  const owner = params.owner?.trim();
  if (owner) {
    searchParams.set("owner", owner);
  }

  const search = params.search?.trim();
  if (search) {
    searchParams.set("search", search);
  }

  if (params.sort_by) {
    searchParams.set("sort_by", params.sort_by);
  }
  if (params.sort_order) {
    searchParams.set("sort_order", params.sort_order);
  }

  const query = searchParams.toString();
  return query ? `?${query}` : "";
}

export async function listDemands(
  params: DemandListParams = {},
  signal?: AbortSignal,
): Promise<DemandListResponse> {
  const queryString = buildDemandListQueryString(params);
  return apiRequest(`${DEMANDS_ENDPOINT}${queryString}`, {
    method: "GET",
    schema: demandListResponseSchema,
    signal,
  });
}

export async function getDemandById(
  id: string,
  signal?: AbortSignal,
): Promise<DemandResponse> {
  return apiRequest(`${DEMANDS_ENDPOINT}/${encodeURIComponent(id)}`, {
    method: "GET",
    schema: demandResponseSchema,
    signal,
  });
}

export async function createDemand(
  payload: DemandWritePayload,
): Promise<DemandResponse> {
  return apiRequest(DEMANDS_ENDPOINT, {
    method: "POST",
    body: payload,
    schema: demandResponseSchema,
  });
}

export async function updateDemand(
  id: string,
  payload: DemandWritePayload,
): Promise<DemandResponse> {
  return apiRequest(`${DEMANDS_ENDPOINT}/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: payload,
    schema: demandResponseSchema,
  });
}

export async function deleteDemand(id: string): Promise<void> {
  return apiRequest<void>(`${DEMANDS_ENDPOINT}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}
