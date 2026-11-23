import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { COMMON_ALLERGENS, Allergen } from '../../../types/models';

interface AllergenPickerProps {
  selectedAllergens: Allergen[];
  onChange: (allergens: Allergen[]) => void;
}

export const AllergenPicker: React.FC<AllergenPickerProps> = ({
  selectedAllergens,
  onChange,
}) => {
  const toggleAllergen = (allergen: Allergen) => {
    if (selectedAllergens.includes(allergen)) {
      onChange(selectedAllergens.filter((a) => a !== allergen));
    } else {
      onChange([...selectedAllergens, allergen]);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.label}>Allergens Present</Text>
      <Text style={styles.hint}>
        Check all potential allergens contained in or handled alongside this dish:
      </Text>
      <View style={styles.chipsContainer}>
        {COMMON_ALLERGENS.map((allergen) => {
          const isSelected = selectedAllergens.includes(allergen);
          return (
            <TouchableOpacity
              key={allergen}
              onPress={() => toggleAllergen(allergen)}
              style={[styles.chip, isSelected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                {allergen.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 4,
  },
  hint: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 8,
  },
  chipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#f9fafb',
  },
  chipSelected: {
    backgroundColor: '#fee2e2',
    borderColor: '#ef4444',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#4b5563',
    textTransform: 'capitalize',
  },
  chipTextSelected: {
    color: '#b91c1c',
    fontWeight: '700',
  },
});
