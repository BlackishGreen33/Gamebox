"use client";

import { useRef } from "react";

import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireInput,
  QuestionnaireItem,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { askPlayerAnswerSchema, MAX_CUSTOM_ANSWER_LENGTH } from "@/libs/games/chat-delivery";
import { useI18n } from "@/libs/i18n/context";

const answerField = "answer";

export type AskPlayerOption = { id: string; label: string; description?: string };

export default function AskPlayerForm({
  question,
  options,
  onAnswer,
}: {
  question: string;
  options: AskPlayerOption[];
  onAnswer: (option: AskPlayerOption) => Promise<void>;
}) {
  const {
    messages: { chat },
  } = useI18n();
  const customInput = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);

  return (
    <Questionnaire
      shortcuts="letters"
      onSubmit={async (event) => {
        event.preventDefault();
        if (submitting.current) return;

        const picked = new FormData(event.currentTarget).get(answerField);
        if (typeof picked !== "string") return;
        const option =
          customInput.current?.form === event.currentTarget
            ? { id: "", label: picked.trim() }
            : options.find(({ id }) => id === picked);
        if (!option || !askPlayerAnswerSchema.safeParse({ optionId: option.id, label: option.label }).success) {
          return;
        }

        submitting.current = true;
        try {
          await onAnswer(option);
        } finally {
          submitting.current = false;
        }
      }}
    >
      <QuestionnaireItem name={answerField} required>
        <QuestionnaireTitle>{question}</QuestionnaireTitle>
        <QuestionnaireChoices>
          {options.map((option) => (
            <QuestionnaireChoice key={option.id} value={option.id}>
              {option.label}
              {option.description && (
                <QuestionnaireChoiceDescription>{option.description}</QuestionnaireChoiceDescription>
              )}
            </QuestionnaireChoice>
          ))}
          <QuestionnaireInput
            ref={customInput}
            aria-label={chat.customAnswer}
            placeholder={chat.customAnswer}
            maxLength={MAX_CUSTOM_ANSWER_LENGTH}
          />
        </QuestionnaireChoices>
        <QuestionnaireError>{chat.chooseAnswer}</QuestionnaireError>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireSubmit size="sm">{chat.submitAnswer}</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}
