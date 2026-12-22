from __future__ import annotations

from typing import Any
from uuid import UUID

import grpc
import pytest
from google.protobuf import struct_pb2

from mirro_worker.clients.board_sync import (
    ANCHOR_NAMES,
    TYPE_NAMES,
    GrpcBoardSync,
    create_mutation,
    delete_mutation,
    object_to_dict,
    update_mutation,
)
from mirro_worker.errors import WorkerError
from mirro_worker.gen.sync.v1 import sync_pb2


class FakeStub:
    def __init__(self) -> None:
        self.requests: list[Any] = []
        self.error: grpc.aio.AioRpcError | None = None

    async def _respond(self, response: Any, request: Any) -> Any:
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        return response

    def GetObjects(self, request: sync_pb2.GetObjectsRequest) -> Any:
        response = sync_pb2.GetObjectsResponse(
            objects=[
                sync_pb2.BoardObject(
                    id="o1",
                    type=sync_pb2.OBJECT_TYPE_STICKY,
                    x=1,
                    y=2,
                    w=3,
                    h=4,
                    text="note",
                    z="a0",
                    parent="frame-1",
                    style={"fill": "butter", "fontSize": 14, "meta": {"ok": True}},
                )
            ]
        )
        return self._respond(response, request)

    def ApplyMutations(self, request: sync_pb2.ApplyMutationsRequest) -> Any:
        response = sync_pb2.ApplyMutationsResponse(
            object_ids=["o1"], changeset_json='{"created":["o1"]}'
        )
        return self._respond(response, request)

    def RevertChangeset(self, request: sync_pb2.RevertChangesetRequest) -> Any:
        return self._respond(
            sync_pb2.RevertChangesetResponse(reverted=1, skipped_conflicts=0), request
        )

    def SaveVersion(self, request: sync_pb2.SaveVersionRequest) -> Any:
        return self._respond(sync_pb2.SaveVersionResponse(version_id="v1"), request)

    def RestoreVersion(self, request: sync_pb2.RestoreVersionRequest) -> Any:
        return self._respond(
            sync_pb2.RestoreVersionResponse(pre_restore_version_id="v0"), request
        )


async def test_ai_origin_credits_the_ai_author_and_keeps_requester_otherwise() -> None:
    stub = FakeStub()
    author = UUID("00000000-0000-4000-8000-0000000000a1")

    async def ai_author() -> UUID:
        return author

    client = GrpcBoardSync("127.0.0.1:1", stub=stub, ai_author=ai_author)
    await client.apply_mutations(
        "board", "requester", "ai:job", [delete_mutation("o1")]
    )
    assert stub.requests[-1].actor_user_id == str(author)
    await client.apply_mutations(
        "board", "requester", "template", [delete_mutation("o1")]
    )
    assert stub.requests[-1].actor_user_id == "requester"
    await client.close()


async def test_grpc_board_sync_calls() -> None:
    stub = FakeStub()
    client = GrpcBoardSync("127.0.0.1:1", stub=stub)
    objects = await client.get_objects("board")
    assert objects[0].id == "o1"
    applied = await client.apply_mutations(
        "board", "user", "ai:job", [delete_mutation("o1")]
    )
    assert applied.object_ids == ["o1"]
    assert stub.requests[-1].origin == "ai:job"
    reverted = await client.revert_changeset("board", "{}", "ai:job")
    assert reverted.reverted == 1
    saved = await client.save_version(
        "board", "v", sync_pb2.VERSION_KIND_MANUAL, "user"
    )
    assert saved.version_id == "v1"
    restored = await client.restore_version("board", "v1", "user")
    assert restored.pre_restore_version_id == "v0"
    await client.close()


async def test_grpc_board_sync_maps_errors() -> None:
    stub = FakeStub()
    client = GrpcBoardSync("127.0.0.1:1", stub=stub)
    cases = [
        (grpc.StatusCode.NOT_FOUND, "board_not_found"),
        (grpc.StatusCode.DEADLINE_EXCEEDED, "request_timeout"),
        (grpc.StatusCode.UNAVAILABLE, "service_unavailable"),
        (grpc.StatusCode.CANCELLED, "service_unavailable"),
        (grpc.StatusCode.INTERNAL, "internal_error"),
    ]
    for status, code in cases:
        stub.error = grpc.aio.AioRpcError(
            status, grpc.aio.Metadata(), grpc.aio.Metadata(), "failed"
        )
        with pytest.raises(WorkerError) as error:
            await client.get_objects("board")
        assert error.value.code == code
    await client.close()


def test_path_mutation_preserves_points_lock_and_stroke_width() -> None:
    fields = {
        "type": "path",
        "points": [0, 0, 20, 30],
        "locked": True,
        "style": {"strokeWidth": 3},
    }
    mutation = create_mutation(fields)
    assert mutation.create.type == sync_pb2.OBJECT_TYPE_PATH
    data = object_to_dict(mutation.create)
    assert data["points"] == fields["points"]
    assert data["locked"] is True
    assert data["style"]["strokeWidth"] == 3


def test_type_names() -> None:
    assert TYPE_NAMES[sync_pb2.OBJECT_TYPE_STICKY] == "sticky"
    assert ANCHOR_NAMES[sync_pb2.ANCHOR_TOP] == "top"


def test_object_to_dict() -> None:
    obj = sync_pb2.BoardObject(
        id="o1",
        type=sync_pb2.OBJECT_TYPE_CONNECTOR,
        x=1,
        y=2,
        w=3,
        h=4,
        rotation=5,
        text="",
        z="a0",
        created_by="u1",
        created_at=10,
        updated_at=20,
        style=sync_pb2.BoardObject().style,
    )
    obj.parent = "frame"
    struct = obj.style
    struct.fields["flag"].bool_value = True
    struct.fields["count"].number_value = 3
    struct.fields["name"].string_value = "x"
    struct.fields["empty"].null_value = struct_pb2.NULL_VALUE
    struct.fields["items"].list_value.values.add().string_value = "a"
    struct.fields["items"].list_value.values.add().number_value = 1
    struct.fields["nested"].struct_value.fields["k"].string_value = "v"
    getattr_func = getattr(obj, "from")
    getattr_func.object_id = "o2"
    getattr_func.anchor = sync_pb2.ANCHOR_RIGHT
    getattr_func.x = 7
    getattr_func.y = 8
    obj.to.x = 9
    data = object_to_dict(obj)
    assert data["type"] == "connector"
    assert data["parent"] == "frame"
    assert data["style"]["flag"] is True
    assert data["style"]["count"] == 3.0
    assert data["style"]["items"] == ["a", 1.0]
    assert data["style"]["nested"] == {"k": "v"}
    assert data["style"]["empty"] is None
    assert data["from"]["objectId"] == "o2"
    assert data["from"]["anchor"] == "right"
    assert data["to"]["objectId"] is None
    assert data["to"]["anchor"] == "center"


def test_mutation_builders() -> None:
    created = create_mutation(
        {
            "id": "o1",
            "type": "sticky",
            "x": 1,
            "y": 2,
            "w": 30,
            "h": 40,
            "text": "hi",
            "parent": "f1",
            "style": {
                "fill": "sky",
                "fontSize": 12,
                "items": ["a", 2, True, None, {"k": 1}],
            },
        }
    )
    assert created.WhichOneof("operation") == "create"
    assert created.create.type == sync_pb2.OBJECT_TYPE_STICKY
    assert created.create.parent == "f1"
    assert created.create.style.fields["fill"].string_value == "sky"
    assert created.create.style.fields["items"].list_value.values[3].null_value == 0
    fallback = create_mutation({"type": "unknown"})
    assert fallback.create.type == sync_pb2.OBJECT_TYPE_RECT
    updated = update_mutation("o1", {"x": 5, "parent": None})
    assert updated.WhichOneof("operation") == "update"
    assert updated.update.id == "o1"
    assert updated.update.fields.fields["x"].number_value == 5
    assert updated.update.fields.fields["parent"].null_value == 0
    deleted = delete_mutation("o1")
    assert deleted.delete.id == "o1"
