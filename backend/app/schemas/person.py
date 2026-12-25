from pydantic import BaseModel, ConfigDict


class PersonResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    full_name: str


class PersonListResponse(BaseModel):
    items: list[PersonResponse]
    total: int
