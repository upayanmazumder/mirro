from __future__ import annotations

from collections.abc import Awaitable, Callable, Sequence
from typing import Any, Protocol, cast
from uuid import UUID

import grpc
from google.protobuf import struct_pb2

from mirro_worker.errors import WorkerError
from mirro_worker.gen.sync.v1 import sync_pb2, sync_pb2_grpc

TYPE_NAMES = {
    sync_pb2.ObjectType.OBJECT_TYPE_STICKY: "sticky",
    sync_pb2.ObjectType.OBJECT_TYPE_RECT: "rect",
    sync_pb2.ObjectType.OBJECT_TYPE_ELLIPSE: "ellipse",
    sync_pb2.ObjectType.OBJECT_TYPE_TEXT: "text",
    sync_pb2.ObjectType.OBJECT_TYPE_CONNECTOR: "connector",
    sync_pb2.ObjectType.OBJECT_TYPE_FRAME: "frame",
    sync_pb2.ObjectType.OBJECT_TYPE_PATH: "path",
}
ANCHOR_NAMES = {
    sync_pb2.Anchor.ANCHOR_TOP: "top",
    sync_pb2.Anchor.ANCHOR_RIGHT: "right",
    sync_pb2.Anchor.ANCHOR_BOTTOM: "bottom",
    sync_pb2.Anchor.ANCHOR_LEFT: "left",
    sync_pb2.Anchor.ANCHOR_CENTER: "center",
}


class BoardSync(Protocol):
    async def get_objects(self, board_id: str) -> list[sync_pb2.BoardObject]: ...
    async def apply_mutations(
        self,
        board_id: str,
        actor_user_id: str,
        origin: str,
        mutations: Sequence[sync_pb2.Mutation],
    ) -> sync_pb2.ApplyMutationsResponse: ...
    async def revert_changeset(
        self, board_id: str, changeset_json: str, origin: str
    ) -> sync_pb2.RevertChangesetResponse: ...
    async def save_version(
        self,
        board_id: str,
        name: str,
        kind: sync_pb2.VersionKind,
        created_by: str | None,
    ) -> sync_pb2.SaveVersionResponse: ...
    async def restore_version(
        self, board_id: str, version_id: str, actor_user_id: str
    ) -> sync_pb2.RestoreVersionResponse: ...
    async def close(self) -> None: ...


class BoardSyncStub(Protocol):
    GetObjects: Callable[
        [sync_pb2.GetObjectsRequest], Awaitable[sync_pb2.GetObjectsResponse]
    ]
    ApplyMutations: Callable[
        [sync_pb2.ApplyMutationsRequest], Awaitable[sync_pb2.ApplyMutationsResponse]
    ]
    RevertChangeset: Callable[
        [sync_pb2.RevertChangesetRequest], Awaitable[sync_pb2.RevertChangesetResponse]
    ]
    SaveVersion: Callable[
        [sync_pb2.SaveVersionRequest], Awaitable[sync_pb2.SaveVersionResponse]
    ]
    RestoreVersion: Callable[
        [sync_pb2.RestoreVersionRequest], Awaitable[sync_pb2.RestoreVersionResponse]
    ]


class GrpcBoardSync:
    def __init__(
        self,
        addr: str,
        *,
        stub: BoardSyncStub | None = None,
        ai_author: Callable[[], Awaitable[UUID]] | None = None,
    ) -> None:
        self._ai_author = ai_author
        self._channel = grpc.aio.insecure_channel(addr) if stub is None else None
        if stub is None:
            if self._channel is None:
                raise RuntimeError("channel is missing")
            raw_stub = sync_pb2_grpc.BoardSyncStub(self._channel)
            stub = cast(BoardSyncStub, raw_stub)
        self._stub = stub

    async def get_objects(self, board_id: str) -> list[sync_pb2.BoardObject]:
        response = await self._call(
            self._stub.GetObjects(sync_pb2.GetObjectsRequest(board_id=board_id))
        )
        return list(response.objects)

    async def apply_mutations(
        self,
        board_id: str,
        actor_user_id: str,
        origin: str,
        mutations: Sequence[sync_pb2.Mutation],
    ) -> sync_pb2.ApplyMutationsResponse:
        # Sync records the actor as the creator of new objects and uses it for
        # nothing else. Undo, permissions and the job record keep the requester.
        if self._ai_author is not None and origin.startswith("ai:"):
            actor_user_id = str(await self._ai_author())
        request = sync_pb2.ApplyMutationsRequest(
            board_id=board_id,
            actor_user_id=actor_user_id,
            origin=origin,
            mutations=list(mutations),
        )
        return await self._call(self._stub.ApplyMutations(request))

    async def revert_changeset(
        self, board_id: str, changeset_json: str, origin: str
    ) -> sync_pb2.RevertChangesetResponse:
        request = sync_pb2.RevertChangesetRequest(
            board_id=board_id, changeset_json=changeset_json, origin=origin
        )
        return await self._call(self._stub.RevertChangeset(request))

    async def save_version(
        self,
        board_id: str,
        name: str,
        kind: sync_pb2.VersionKind,
        created_by: str | None,
    ) -> sync_pb2.SaveVersionResponse:
        request = sync_pb2.SaveVersionRequest(
            board_id=board_id, name=name, kind=kind, created_by=created_by
        )
        return await self._call(self._stub.SaveVersion(request))

    async def restore_version(
        self, board_id: str, version_id: str, actor_user_id: str
    ) -> sync_pb2.RestoreVersionResponse:
        request = sync_pb2.RestoreVersionRequest(
            board_id=board_id, version_id=version_id, actor_user_id=actor_user_id
        )
        return await self._call(self._stub.RestoreVersion(request))

    async def close(self) -> None:
        if self._channel is not None:
            await self._channel.close()

    async def _call[ResponseT](self, call: Awaitable[ResponseT]) -> ResponseT:
        try:
            return await call
        except grpc.aio.AioRpcError as exc:
            raise WorkerError(_map_grpc_code(exc.code()), cause=exc) from exc


def _map_grpc_code(code: grpc.StatusCode) -> str:
    if code == grpc.StatusCode.NOT_FOUND:
        return "board_not_found"
    if code == grpc.StatusCode.DEADLINE_EXCEEDED:
        return "request_timeout"
    if code in (grpc.StatusCode.UNAVAILABLE, grpc.StatusCode.CANCELLED):
        return "service_unavailable"
    return "internal_error"


def object_to_dict(obj: sync_pb2.BoardObject) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": obj.id,
        "type": TYPE_NAMES.get(obj.type, "rect"),
        "x": obj.x,
        "y": obj.y,
        "w": obj.w,
        "h": obj.h,
        "rotation": obj.rotation,
        "text": obj.text,
        "z": obj.z,
        "parent": obj.parent if obj.HasField("parent") else None,
        "style": _struct_to_dict(obj.style),
        "createdBy": obj.created_by,
        "createdAt": obj.created_at,
        "updatedAt": obj.updated_at,
        "locked": obj.locked,
    }
    if obj.type == sync_pb2.ObjectType.OBJECT_TYPE_PATH:
        data["points"] = list(obj.points)
    if obj.HasField("from"):
        data["from"] = _endpoint_to_dict(getattr(obj, "from"))
    if obj.HasField("to"):
        data["to"] = _endpoint_to_dict(obj.to)
    return data


def create_mutation(fields: dict[str, Any]) -> sync_pb2.Mutation:
    obj = sync_pb2.BoardObject(
        type=_type_value(fields.get("type", "rect")),
        x=float(fields.get("x", 0.0)),
        y=float(fields.get("y", 0.0)),
        w=float(fields.get("w", 0.0)),
        h=float(fields.get("h", 0.0)),
        rotation=float(fields.get("rotation", 0.0)),
        text=str(fields.get("text", "")),
        locked=bool(fields.get("locked", False)),
        points=fields.get("points", []),
    )
    if fields.get("id"):
        obj.id = str(fields["id"])
    if fields.get("parent") is not None:
        obj.parent = str(fields["parent"])
    style = fields.get("style")
    if isinstance(style, dict):
        _dict_to_struct(cast(dict[str, Any], style), obj.style)
    endpoint_from = fields.get("from")
    if isinstance(endpoint_from, dict):
        _dict_to_endpoint(cast(dict[str, Any], endpoint_from), getattr(obj, "from"))
    endpoint_to = fields.get("to")
    if isinstance(endpoint_to, dict):
        _dict_to_endpoint(cast(dict[str, Any], endpoint_to), obj.to)
    return sync_pb2.Mutation(create=obj)


def update_mutation(object_id: str, fields: dict[str, Any]) -> sync_pb2.Mutation:
    update = sync_pb2.UpdateMutation(id=object_id)
    _dict_to_struct(fields, update.fields)
    return sync_pb2.Mutation(update=update)


def delete_mutation(object_id: str) -> sync_pb2.Mutation:
    return sync_pb2.Mutation(delete=sync_pb2.DeleteMutation(id=object_id))


def _dict_to_endpoint(endpoint: dict[str, Any], target: sync_pb2.Endpoint) -> None:
    object_id = endpoint.get("objectId")
    if isinstance(object_id, str) and object_id:
        target.object_id = object_id
    anchor = endpoint.get("anchor")
    if isinstance(anchor, str):
        for enum_value, label in ANCHOR_NAMES.items():
            if label == anchor:
                target.anchor = enum_value
                break
    x = endpoint.get("x")
    y = endpoint.get("y")
    target.x = float(x) if isinstance(x, int | float) else 0.0
    target.y = float(y) if isinstance(y, int | float) else 0.0


def _endpoint_to_dict(endpoint: sync_pb2.Endpoint) -> dict[str, Any]:
    return {
        "objectId": endpoint.object_id if endpoint.HasField("object_id") else None,
        "anchor": ANCHOR_NAMES.get(endpoint.anchor, "center"),
        "x": endpoint.x,
        "y": endpoint.y,
    }


def _type_value(name: object) -> sync_pb2.ObjectType:
    for enum_value, label in TYPE_NAMES.items():
        if label == name:
            return enum_value
    return sync_pb2.ObjectType.OBJECT_TYPE_RECT


def _struct_to_dict(value: struct_pb2.Struct) -> dict[str, Any]:
    return {key: _value_to_python(value.fields[key]) for key in value.fields}


def _value_to_python(value: struct_pb2.Value) -> Any:
    kind = value.WhichOneof("kind")
    if kind == "struct_value":
        return _struct_to_dict(value.struct_value)
    if kind == "list_value":
        return [_value_to_python(item) for item in value.list_value.values]
    if kind == "number_value":
        return value.number_value
    if kind == "string_value":
        return value.string_value
    if kind == "bool_value":
        return value.bool_value
    return None


def _dict_to_struct(data: dict[str, Any], target: struct_pb2.Struct) -> None:
    for key, value in data.items():
        _set_struct_value(target, key, value)


def _set_struct_value(target: struct_pb2.Struct, key: str, value: Any) -> None:
    if isinstance(value, dict):
        _dict_to_struct(cast(dict[str, Any], value), target.fields[key].struct_value)
    elif isinstance(value, list):
        target.fields[key].list_value.SetInParent()
        for item in cast(list[Any], value):
            _append_value(target.fields[key].list_value, item)
    elif isinstance(value, bool):
        target.fields[key].bool_value = value
    elif isinstance(value, int | float):
        target.fields[key].number_value = float(value)
    elif isinstance(value, str):
        target.fields[key].string_value = value
    elif value is None:
        target.fields[key].null_value = struct_pb2.NullValue.NULL_VALUE


def _append_value(target: struct_pb2.ListValue, value: Any) -> None:
    item = target.values.add()
    if isinstance(value, dict):
        _dict_to_struct(cast(dict[str, Any], value), item.struct_value)
    elif isinstance(value, list):
        for nested in cast(list[Any], value):
            _append_value(item.list_value, nested)
    elif isinstance(value, bool):
        item.bool_value = value
    elif isinstance(value, int | float):
        item.number_value = float(value)
    elif isinstance(value, str):
        item.string_value = value
    elif value is None:
        item.null_value = struct_pb2.NullValue.NULL_VALUE
