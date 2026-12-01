"use client";

import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoiceDescription,
  QuestionnaireChoices,
  QuestionnaireError,
  QuestionnaireItem,
  QuestionnaireSubmit,
  QuestionnaireTitle,
} from "@/components/ui/questionnaire";
import { useI18n } from "@/libs/i18n/context";

export type AskPlayerOption = { id: string; label: string; description?: string };

export default function AskPlayerForm({
  question,
  options,
  onAnswer,
}: {
  question: string;
  options: AskPlayerOption[];
  onAnswer: (option: AskPlayerOption) => void;
}) {
  const {
    messages: { chat },
  } = useI18n();

  return (
    <Questionnaire
      shortcuts="letters"
      onSubmit={(event) => {
        event.preventDefault();
        const picked = new FormData(event.currentTarget).get("answer");
        const option = options.find(({ id }) => id === picked);
        if (option) onAnswer(option);
      }}
    >
      <QuestionnaireItem name="answer" required>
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
        </QuestionnaireChoices>
        <QuestionnaireError>{chat.chooseAnswer}</QuestionnaireError>
      </QuestionnaireItem>
      <QuestionnaireActions>
        <QuestionnaireSubmit size="sm">{chat.submitAnswer}</QuestionnaireSubmit>
      </QuestionnaireActions>
    </Questionnaire>
  );
}
