from google.protobuf import struct_pb2 as _struct_pb2
from google.protobuf.internal import containers as _containers
from google.protobuf.internal import enum_type_wrapper as _enum_type_wrapper
from google.protobuf import descriptor as _descriptor
from google.protobuf import message as _message
from collections.abc import Iterable as _Iterable, Mapping as _Mapping
from typing import Any as _Any, ClassVar as _ClassVar, Optional as _Optional, Union as _Union

DESCRIPTOR: _descriptor.FileDescriptor

class ObjectType(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    OBJECT_TYPE_UNSPECIFIED: _ClassVar[ObjectType]
    OBJECT_TYPE_STICKY: _ClassVar[ObjectType]
    OBJECT_TYPE_RECT: _ClassVar[ObjectType]
    OBJECT_TYPE_ELLIPSE: _ClassVar[ObjectType]
    OBJECT_TYPE_TEXT: _ClassVar[ObjectType]
    OBJECT_TYPE_CONNECTOR: _ClassVar[ObjectType]
    OBJECT_TYPE_FRAME: _ClassVar[ObjectType]
    OBJECT_TYPE_PATH: _ClassVar[ObjectType]

class Anchor(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    ANCHOR_UNSPECIFIED: _ClassVar[Anchor]
    ANCHOR_TOP: _ClassVar[Anchor]
    ANCHOR_RIGHT: _ClassVar[Anchor]
    ANCHOR_BOTTOM: _ClassVar[Anchor]
    ANCHOR_LEFT: _ClassVar[Anchor]
    ANCHOR_CENTER: _ClassVar[Anchor]

class VersionKind(int, metaclass=_enum_type_wrapper.EnumTypeWrapper):
    __slots__ = ()
    VERSION_KIND_UNSPECIFIED: _ClassVar[VersionKind]
    VERSION_KIND_AUTO: _ClassVar[VersionKind]
    VERSION_KIND_MANUAL: _ClassVar[VersionKind]
    VERSION_KIND_PRE_RESTORE: _ClassVar[VersionKind]
OBJECT_TYPE_UNSPECIFIED: ObjectType
OBJECT_TYPE_STICKY: ObjectType
OBJECT_TYPE_RECT: ObjectType
OBJECT_TYPE_ELLIPSE: ObjectType
OBJECT_TYPE_TEXT: ObjectType
OBJECT_TYPE_CONNECTOR: ObjectType
OBJECT_TYPE_FRAME: ObjectType
OBJECT_TYPE_PATH: ObjectType
ANCHOR_UNSPECIFIED: Anchor
ANCHOR_TOP: Anchor
ANCHOR_RIGHT: Anchor
ANCHOR_BOTTOM: Anchor
ANCHOR_LEFT: Anchor
ANCHOR_CENTER: Anchor
VERSION_KIND_UNSPECIFIED: VersionKind
VERSION_KIND_AUTO: VersionKind
VERSION_KIND_MANUAL: VersionKind
VERSION_KIND_PRE_RESTORE: VersionKind

class Endpoint(_message.Message):
    __slots__ = ("object_id", "anchor", "x", "y")
    OBJECT_ID_FIELD_NUMBER: _ClassVar[int]
    ANCHOR_FIELD_NUMBER: _ClassVar[int]
    X_FIELD_NUMBER: _ClassVar[int]
    Y_FIELD_NUMBER: _ClassVar[int]
    object_id: str
    anchor: Anchor
    x: float
    y: float
    def __init__(self, object_id: _Optional[str] = ..., anchor: _Optional[_Union[Anchor, str]] = ..., x: _Optional[float] = ..., y: _Optional[float] = ...) -> None: ...

class BoardObject(_message.Message):
    __slots__ = ("id", "type", "x", "y", "w", "h", "rotation", "text", "z", "parent", "style", "created_by", "created_at", "updated_at", "to", "points", "locked")
    ID_FIELD_NUMBER: _ClassVar[int]
    TYPE_FIELD_NUMBER: _ClassVar[int]
    X_FIELD_NUMBER: _ClassVar[int]
    Y_FIELD_NUMBER: _ClassVar[int]
    W_FIELD_NUMBER: _ClassVar[int]
    H_FIELD_NUMBER: _ClassVar[int]
    ROTATION_FIELD_NUMBER: _ClassVar[int]
    TEXT_FIELD_NUMBER: _ClassVar[int]
    Z_FIELD_NUMBER: _ClassVar[int]
    PARENT_FIELD_NUMBER: _ClassVar[int]
    STYLE_FIELD_NUMBER: _ClassVar[int]
    CREATED_BY_FIELD_NUMBER: _ClassVar[int]
    CREATED_AT_FIELD_NUMBER: _ClassVar[int]
    UPDATED_AT_FIELD_NUMBER: _ClassVar[int]
    FROM_FIELD_NUMBER: _ClassVar[int]
    TO_FIELD_NUMBER: _ClassVar[int]
    POINTS_FIELD_NUMBER: _ClassVar[int]
    LOCKED_FIELD_NUMBER: _ClassVar[int]
    id: str
    type: ObjectType
    x: float
    y: float
    w: float
    h: float
    rotation: float
    text: str
    z: str
    parent: str
    style: _struct_pb2.Struct
    created_by: str
    created_at: int
    updated_at: int
    to: Endpoint
    points: _containers.RepeatedScalarFieldContainer[float]
    locked: bool
    def __init__(self, id: _Optional[str] = ..., type: _Optional[_Union[ObjectType, str]] = ..., x: _Optional[float] = ..., y: _Optional[float] = ..., w: _Optional[float] = ..., h: _Optional[float] = ..., rotation: _Optional[float] = ..., text: _Optional[str] = ..., z: _Optional[str] = ..., parent: _Optional[str] = ..., style: _Optional[_Union[_struct_pb2.Struct, _Mapping[_Any, _Any]]] = ..., created_by: _Optional[str] = ..., created_at: _Optional[int] = ..., updated_at: _Optional[int] = ..., to: _Optional[_Union[Endpoint, _Mapping[_Any, _Any]]] = ..., points: _Optional[_Iterable[float]] = ..., locked: _Optional[bool] = ..., **kwargs) -> None: ...

class Mutation(_message.Message):
    __slots__ = ("create", "update", "delete")
    CREATE_FIELD_NUMBER: _ClassVar[int]
    UPDATE_FIELD_NUMBER: _ClassVar[int]
    DELETE_FIELD_NUMBER: _ClassVar[int]
    create: BoardObject
    update: UpdateMutation
    delete: DeleteMutation
    def __init__(self, create: _Optional[_Union[BoardObject, _Mapping[_Any, _Any]]] = ..., update: _Optional[_Union[UpdateMutation, _Mapping[_Any, _Any]]] = ..., delete: _Optional[_Union[DeleteMutation, _Mapping[_Any, _Any]]] = ...) -> None: ...

class UpdateMutation(_message.Message):
    __slots__ = ("id", "fields")
    ID_FIELD_NUMBER: _ClassVar[int]
    FIELDS_FIELD_NUMBER: _ClassVar[int]
    id: str
    fields: _struct_pb2.Struct
    def __init__(self, id: _Optional[str] = ..., fields: _Optional[_Union[_struct_pb2.Struct, _Mapping[_Any, _Any]]] = ...) -> None: ...

class DeleteMutation(_message.Message):
    __slots__ = ("id",)
    ID_FIELD_NUMBER: _ClassVar[int]
    id: str
    def __init__(self, id: _Optional[str] = ...) -> None: ...

class GetObjectsRequest(_message.Message):
    __slots__ = ("board_id",)
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    def __init__(self, board_id: _Optional[str] = ...) -> None: ...

class GetVersionObjectsRequest(_message.Message):
    __slots__ = ("board_id", "version_id")
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    VERSION_ID_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    version_id: str
    def __init__(self, board_id: _Optional[str] = ..., version_id: _Optional[str] = ...) -> None: ...

class GetVersionObjectsResponse(_message.Message):
    __slots__ = ("objects",)
    OBJECTS_FIELD_NUMBER: _ClassVar[int]
    objects: _containers.RepeatedCompositeFieldContainer[BoardObject]
    def __init__(self, objects: _Optional[_Iterable[_Union[BoardObject, _Mapping[_Any, _Any]]]] = ...) -> None: ...

class GetObjectsResponse(_message.Message):
    __slots__ = ("objects",)
    OBJECTS_FIELD_NUMBER: _ClassVar[int]
    objects: _containers.RepeatedCompositeFieldContainer[BoardObject]
    def __init__(self, objects: _Optional[_Iterable[_Union[BoardObject, _Mapping[_Any, _Any]]]] = ...) -> None: ...

class ApplyMutationsRequest(_message.Message):
    __slots__ = ("board_id", "actor_user_id", "origin", "mutations")
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    ACTOR_USER_ID_FIELD_NUMBER: _ClassVar[int]
    ORIGIN_FIELD_NUMBER: _ClassVar[int]
    MUTATIONS_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    actor_user_id: str
    origin: str
    mutations: _containers.RepeatedCompositeFieldContainer[Mutation]
    def __init__(self, board_id: _Optional[str] = ..., actor_user_id: _Optional[str] = ..., origin: _Optional[str] = ..., mutations: _Optional[_Iterable[_Union[Mutation, _Mapping[_Any, _Any]]]] = ...) -> None: ...

class ApplyMutationsResponse(_message.Message):
    __slots__ = ("object_ids", "changeset_json")
    OBJECT_IDS_FIELD_NUMBER: _ClassVar[int]
    CHANGESET_JSON_FIELD_NUMBER: _ClassVar[int]
    object_ids: _containers.RepeatedScalarFieldContainer[str]
    changeset_json: str
    def __init__(self, object_ids: _Optional[_Iterable[str]] = ..., changeset_json: _Optional[str] = ...) -> None: ...

class RevertChangesetRequest(_message.Message):
    __slots__ = ("board_id", "changeset_json", "origin")
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    CHANGESET_JSON_FIELD_NUMBER: _ClassVar[int]
    ORIGIN_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    changeset_json: str
    origin: str
    def __init__(self, board_id: _Optional[str] = ..., changeset_json: _Optional[str] = ..., origin: _Optional[str] = ...) -> None: ...

class RevertChangesetResponse(_message.Message):
    __slots__ = ("reverted", "skipped_conflicts")
    REVERTED_FIELD_NUMBER: _ClassVar[int]
    SKIPPED_CONFLICTS_FIELD_NUMBER: _ClassVar[int]
    reverted: int
    skipped_conflicts: int
    def __init__(self, reverted: _Optional[int] = ..., skipped_conflicts: _Optional[int] = ...) -> None: ...

class SaveVersionRequest(_message.Message):
    __slots__ = ("board_id", "name", "kind", "created_by")
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    NAME_FIELD_NUMBER: _ClassVar[int]
    KIND_FIELD_NUMBER: _ClassVar[int]
    CREATED_BY_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    name: str
    kind: VersionKind
    created_by: str
    def __init__(self, board_id: _Optional[str] = ..., name: _Optional[str] = ..., kind: _Optional[_Union[VersionKind, str]] = ..., created_by: _Optional[str] = ...) -> None: ...

class SaveVersionResponse(_message.Message):
    __slots__ = ("version_id",)
    VERSION_ID_FIELD_NUMBER: _ClassVar[int]
    version_id: str
    def __init__(self, version_id: _Optional[str] = ...) -> None: ...

class RestoreVersionRequest(_message.Message):
    __slots__ = ("board_id", "version_id", "actor_user_id")
    BOARD_ID_FIELD_NUMBER: _ClassVar[int]
    VERSION_ID_FIELD_NUMBER: _ClassVar[int]
    ACTOR_USER_ID_FIELD_NUMBER: _ClassVar[int]
    board_id: str
    version_id: str
    actor_user_id: str
    def __init__(self, board_id: _Optional[str] = ..., version_id: _Optional[str] = ..., actor_user_id: _Optional[str] = ...) -> None: ...

class RestoreVersionResponse(_message.Message):
    __slots__ = ("pre_restore_version_id",)
    PRE_RESTORE_VERSION_ID_FIELD_NUMBER: _ClassVar[int]
    pre_restore_version_id: str
    def __init__(self, pre_restore_version_id: _Optional[str] = ...) -> None: ...
