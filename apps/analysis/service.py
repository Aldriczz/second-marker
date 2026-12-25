"""POST /analyse. The caller sends ids and marks, never a name, and gets signals back."""

from typing import Annotated

from fastapi import FastAPI
from pydantic import BaseModel, ConfigDict, Field, model_validator
from pydantic.alias_generators import to_camel

import method
import tracing

app = FastAPI(title="Marker analysis", docs_url=None, redoc_url=None, openapi_url=None)
tracing.start(app)

Identifier = Annotated[str, Field(min_length=1, max_length=36)]


class Input(BaseModel):
    # An extra field is an error, so a name cannot be sent by accident.
    model_config = ConfigDict(alias_generator=to_camel, extra="forbid")


class Mark(Input):
    marker: Identifier
    points: float = Field(ge=0, allow_inf_nan=False)


class Submission(Input):
    first: Mark
    second: Mark


class AnalyseInput(Input):
    max_total: float = Field(gt=0, allow_inf_nan=False)
    # The same number as in analysis.service.ts, which says so on the page when there are more.
    submissions: list[Submission] = Field(max_length=20_000)

    @model_validator(mode="after")
    def marks_are_possible(self) -> "AnalyseInput":
        for submission in self.submissions:
            if submission.first.marker == submission.second.marker:
                raise ValueError("A submission needs two different markers.")
            if max(submission.first.points, submission.second.points) > self.max_total:
                raise ValueError("A mark is above the maximum.")
        return self


class Output(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, from_attributes=True, populate_by_name=True)


class MarkerOutput(Output):
    id: str
    compared: int
    partners: int
    leaning_signal: method.LeaningSignal
    leaning: float | None
    leaning_low: float | None
    leaning_high: float | None
    scatter_signal: method.ScatterSignal
    scatter: float | None


class AgreementOutput(Output):
    icc: float
    icc_low: float
    icc_high: float
    typical_difference: float


class AnalyseOutput(Output):
    submissions: int
    markers: list[MarkerOutput]
    agreement: AgreementOutput | None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# A plain function, so FastAPI runs it in a thread and /health still answers during a long analysis.
@app.post("/analyse")
def analyse(body: AnalyseInput) -> AnalyseOutput:
    pairs = [
        method.Pair(entry.first.marker, entry.first.points, entry.second.marker, entry.second.points)
        for entry in body.submissions
    ]
    return AnalyseOutput.model_validate(method.analyse(pairs, body.max_total))
