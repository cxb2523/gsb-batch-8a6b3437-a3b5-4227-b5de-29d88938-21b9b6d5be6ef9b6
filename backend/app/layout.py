"""Validate editable layout data before generating markup and CSS."""
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, model_validator

class Element(BaseModel):
    model_config = ConfigDict(extra='ignore')
    id: str = Field(pattern=r'^[a-zA-Z][a-zA-Z0-9_-]{0,79}$')
    type: Literal['container', 'input', 'button', 'text', 'image']
    x: float = Field(ge=0, le=10000, allow_inf_nan=False)
    y: float = Field(ge=0, le=10000, allow_inf_nan=False)
    width: float = Field(gt=0, le=10000, allow_inf_nan=False)
    height: float = Field(gt=0, le=10000, allow_inf_nan=False)
    text: str = Field(default='', max_length=10000)
    background: str = Field(default='#ffffff', pattern=r'^#[0-9a-fA-F]{6}$')
    border: str = Field(default='#cbd5e1', pattern=r'^#[0-9a-fA-F]{6}$')
    color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    font_size: float | None = Field(default=None, ge=1, le=500, allow_inf_nan=False)
    font_family: Literal['sans-serif', 'serif', 'monospace', 'Inter', 'Roboto', 'Open Sans', 'Montserrat', 'Poppins', 'Lato'] = 'sans-serif'
    font_weight: Literal[400, 500, 600, 700] = 400
    line_height: float | None = Field(default=None, ge=0.5, le=3, allow_inf_nan=False)
    text_align: Literal['left', 'center', 'right'] | None = None
    wrap: bool = False
    border_width: float = Field(default=1, ge=0, le=50, allow_inf_nan=False)
    radius: float = Field(default=0, ge=0, le=5000, allow_inf_nan=False)
    geometry: Literal['rounded-rectangle', 'ellipse'] = 'rounded-rectangle'
    parent_id: str | None = None
    src: str | None = Field(default=None, max_length=1_500_000, pattern=r'^data:image/(png|jpeg);base64,[A-Za-z0-9+/=]+$')
    placeholder: str | None = Field(default=None, max_length=500)
    # Text only: how the export marks it up (heading level, paragraph, link or plain).
    tag: Literal['h1', 'h2', 'h3', 'p', 'a', 'div'] | None = None
    # Dark scheme colours chosen by the user; unset means worked out from the light colours.
    dark_background: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    dark_border: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    dark_color: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    confidence: float | None = Field(default=None, ge=0, le=1, allow_inf_nan=False)

class Viewport(BaseModel):
    width: int = Field(gt=0, le=10000)
    height: int = Field(gt=0, le=10000)

class Layout(BaseModel):
    # Kept so projects saved before the stacked-mobile export was removed still load; ignored.
    responsive: bool = False
    version: Literal[1] = 1
    viewport: Viewport
    background: str = Field(pattern=r'^#[0-9a-fA-F]{6}$')
    # Exports add a dark colour scheme that follows the visitor's system setting.
    dark_mode: bool = False
    dark_background: str | None = Field(default=None, pattern=r'^#[0-9a-fA-F]{6}$')
    elements: list[Element] = Field(max_length=500)
    limitations: list[str] = Field(default_factory=list, max_length=20)

    @model_validator(mode='after')
    def unique_ids(self):
        if len({e.id for e in self.elements}) != len(self.elements):
            raise ValueError('Element IDs must be unique.')
        return self
